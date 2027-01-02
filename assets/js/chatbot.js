/* MistCulture — Haramain Sanctuary AI Grow Assistant Drawer */
(function () {
	'use strict';

	var doc = document;
	var cfg = (window.mistculture && window.mistculture.chatbot) || {};
	var root = doc.getElementById('mc-ai-drawer-root');
	var launcher = doc.getElementById('mc-ai-launcher');
	if (!root || !launcher || !cfg.endpoint) {
		return;
	}

	var STORAGE_KEY = 'mc_ai_chat_history_v1';
	var MAX_HISTORY = 6;
	var MAX_IMAGE_EDGE = 1024;
	var MAX_IMAGE_BYTES = 730000;
	var REQUEST_TIMEOUT_MS = 32000;

	var QUICK_PROMPTS = [
		'Lettuce EC, pH & VPD targets',
		'Why are lower leaves yellowing?',
		'Calcium nitrate Tank A/B mixing',
		'Pythium root rot recovery'
	];

	var state = {
		isOpen: false,
		isSending: false,
		messages: [],
		stagedImage: null,
		lastFailed: null
	};

	var ui = {};

	function svgEl(viewBox, paths, size) {
		var ns = 'http:' + '//www.w3.org/2000/svg';
		var svg = doc.createElementNS(ns, 'svg');
		svg.setAttribute('width', String(size || 18));
		svg.setAttribute('height', String(size || 18));
		svg.setAttribute('viewBox', viewBox);
		svg.setAttribute('fill', 'none');
		svg.setAttribute('stroke', 'currentColor');
		svg.setAttribute('stroke-width', '1.9');
		svg.setAttribute('stroke-linecap', 'round');
		svg.setAttribute('stroke-linejoin', 'round');
		svg.setAttribute('aria-hidden', 'true');
		for (var i = 0; i < paths.length; i++) {
			var p = doc.createElementNS(ns, 'path');
			p.setAttribute('d', paths[i]);
			svg.appendChild(p);
		}
		return svg;
	}

	function isAllowedMistCultureUrl(raw) {
		if (!raw || typeof raw !== 'string') {
			return false;
		}
		try {
			var u = new URL(raw.trim());
			return u.protocol === 'https:' && (u.hostname === 'mistculture.com' || u.hostname === 'www.mistculture.com');
		} catch (e) {
			return false;
		}
	}

	function loadHistory() {
		try {
			var raw = window.sessionStorage.getItem(STORAGE_KEY);
			if (!raw) {
				return [];
			}
			var parsed = JSON.parse(raw);
			if (!Array.isArray(parsed)) {
				return [];
			}
			return parsed.filter(function (m) {
				return m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string';
			}).slice(-MAX_HISTORY);
		} catch (e) {
			return [];
		}
	}

	function saveHistory() {
		try {
			var compact = state.messages.slice(-MAX_HISTORY).map(function (m) {
				return {
					role: m.role,
					content: String(m.content || '').slice(0, 2400),
					provider: m.provider || '',
					model: m.model || '',
					fallbackUsed: !!m.fallbackUsed,
					hasImage: !!m.hasImage,
					citations: Array.isArray(m.citations) ? m.citations.slice(0, 4) : [],
					followUpQuestions: Array.isArray(m.followUpQuestions) ? m.followUpQuestions.slice(0, 3) : []
				};
			});
			window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
		} catch (e) {}
	}

	function appendInlineNodes(parent, text) {
		var remaining = String(text || '');
		while (remaining.length > 0) {
			var mLink = remaining.match(/\[([^\]]+)\]\(([^)\s]+)\)/);
			var mBold = remaining.match(/\*\*([^*]+)\*\*/);
			var mCode = remaining.match(/`([^`]+)`/);
			var mUrl = remaining.match(/https:\/\/(?:www\.)?mistculture\.com[^\s<>)"']*/);

			var best = null;
			var bestType = '';
			var candidates = [
				{ m: mLink, t: 'link' },
				{ m: mBold, t: 'bold' },
				{ m: mCode, t: 'code' },
				{ m: mUrl, t: 'url' }
			];

			for (var i = 0; i < candidates.length; i++) {
				var c = candidates[i];
				if (c.m && (best === null || c.m.index < best.index)) {
					best = c.m;
					bestType = c.t;
				}
			}

			if (!best) {
				parent.appendChild(doc.createTextNode(remaining));
				break;
			}

			if (best.index > 0) {
				parent.appendChild(doc.createTextNode(remaining.slice(0, best.index)));
			}

			if (bestType === 'link') {
				var label = best[1];
				var href = best[2];
				if (isAllowedMistCultureUrl(href)) {
					var a = doc.createElement('a');
					a.href = href;
					a.target = '_blank';
					a.rel = 'noopener noreferrer';
					a.textContent = label;
					parent.appendChild(a);
				} else {
					parent.appendChild(doc.createTextNode(label));
				}
				remaining = remaining.slice(best.index + best[0].length);
			} else if (bestType === 'bold') {
				var strong = doc.createElement('strong');
				strong.textContent = best[1];
				parent.appendChild(strong);
				remaining = remaining.slice(best.index + best[0].length);
			} else if (bestType === 'code') {
				var code = doc.createElement('code');
				code.textContent = best[1];
				parent.appendChild(code);
				remaining = remaining.slice(best.index + best[0].length);
			} else if (bestType === 'url') {
				var rawUrl = best[0].replace(/[.,;:!?]+$/, '');
				var trailing = best[0].slice(rawUrl.length);
				if (isAllowedMistCultureUrl(rawUrl)) {
					var bareA = doc.createElement('a');
					bareA.href = rawUrl;
					bareA.target = '_blank';
					bareA.rel = 'noopener noreferrer';
					var shortLabel = rawUrl;
					try {
						var parsedBare = new URL(rawUrl);
						shortLabel = (parsedBare.pathname && parsedBare.pathname !== '/')
							? (parsedBare.pathname + parsedBare.search)
							: parsedBare.hostname;
					} catch (e) {}
					bareA.textContent = shortLabel;
					parent.appendChild(bareA);
				} else {
					parent.appendChild(doc.createTextNode(rawUrl));
				}
				if (trailing) {
					parent.appendChild(doc.createTextNode(trailing));
				}
				remaining = remaining.slice(best.index + best[0].length);
			}
		}
	}

	function renderSafeMarkdown(container, markdown) {
		container.className = 'mc-ai-md';
		var lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
		var listEl = null;
		var listType = '';
		var paraLines = [];

		function flushPara() {
			if (!paraLines.length) {
				return;
			}
			var p = doc.createElement('p');
			appendInlineNodes(p, paraLines.join(' '));
			container.appendChild(p);
			paraLines = [];
		}

		function flushList() {
			if (listEl) {
				container.appendChild(listEl);
				listEl = null;
				listType = '';
			}
		}

		function nextNonEmptyLineType(startIdx) {
			for (var k = startIdx; k < lines.length; k++) {
				var nextLine = lines[k].trim();
				if (!nextLine) {
					continue;
				}
				if (/^[-*•]\s+/.test(nextLine)) {
					return 'ul';
				}
				if (/^\d+\.\s+/.test(nextLine)) {
					return 'ol';
				}
				return '';
			}
			return '';
		}

		for (var i = 0; i < lines.length; i++) {
			var line = lines[i].trim();
			if (!line) {
				flushPara();
				if (!listEl || nextNonEmptyLineType(i + 1) !== listType) {
					flushList();
				}
				continue;
			}
			var hMatch = line.match(/^#{1,4}\s+(.+)$/);
			if (hMatch) {
				flushPara();
				flushList();
				var h = doc.createElement('h4');
				h.className = 'mc-ai-md-h';
				appendInlineNodes(h, hMatch[1]);
				container.appendChild(h);
				continue;
			}
			var ulMatch = line.match(/^[-*•]\s+(.+)$/);
			if (ulMatch) {
				flushPara();
				if (listType !== 'ul') {
					flushList();
					listEl = doc.createElement('ul');
					listType = 'ul';
				}
				var uli = doc.createElement('li');
				appendInlineNodes(uli, ulMatch[1]);
				listEl.appendChild(uli);
				continue;
			}
			var olMatch = line.match(/^(\d+)\.\s+(.+)$/);
			if (olMatch) {
				flushPara();
				var itemNum = parseInt(olMatch[1], 10);
				if (listType !== 'ol') {
					flushList();
					listEl = doc.createElement('ol');
					if (itemNum > 1) {
						listEl.setAttribute('start', String(itemNum));
					}
					listType = 'ol';
				}
				var oli = doc.createElement('li');
				appendInlineNodes(oli, olMatch[2]);
				listEl.appendChild(oli);
				continue;
			}
			flushList();
			paraLines.push(line);
		}
		flushPara();
		flushList();
	}

	function citationBadgeLabel(sourceType) {
		if (sourceType === 'tool') {
			return 'Grow Lab Tool';
		}
		if (sourceType === 'post') {
			return 'MistCulture Guide';
		}
		return 'Agronomy Pack';
	}

	function providerLabel() {
		return '';
	}

	function appendDisclaimerContent(el) {
		el.appendChild(doc.createTextNode("AI answers can be wrong — verify critical dosing. Photos are sent for analysis only; don't upload faces or personal info. "));
		var priv = doc.createElement('a');
		priv.href = 'https://mistculture.com/privacy-policy/';
		priv.target = '_blank';
		priv.rel = 'noopener noreferrer';
		priv.textContent = 'Privacy Policy';
		el.appendChild(priv);
	}

	function buildWelcomeCard() {
		var box = doc.createElement('div');
		box.className = 'mc-ai-welcome';

		var title = doc.createElement('h3');
		title.className = 'mc-ai-welcome-title';
		title.textContent = 'Ask MistCulture Agronomy AI';

		var desc = doc.createElement('p');
		desc.className = 'mc-ai-welcome-desc';
		desc.textContent = 'Get crop EC, pH, and VPD targets, nutrient mixing formulas, IPM protocols, or upload a plant photo for symptom analysis.';

		var chips = doc.createElement('div');
		chips.className = 'mc-ai-quick-chips';
		for (var i = 0; i < QUICK_PROMPTS.length; i++) {
			(function (promptText) {
				var btn = doc.createElement('button');
				btn.type = 'button';
				btn.className = 'mc-ai-chip';
				btn.textContent = promptText;
				btn.addEventListener('click', function () {
					sendPrompt(promptText);
				});
				chips.appendChild(btn);
			})(QUICK_PROMPTS[i]);
		}

		var welcomeNote = doc.createElement('p');
		welcomeNote.className = 'mc-ai-welcome-disclaimer';
		appendDisclaimerContent(welcomeNote);

		box.appendChild(title);
		box.appendChild(desc);
		box.appendChild(chips);
		box.appendChild(welcomeNote);
		return box;
	}

	function renderMessageNode(msg, isLastAssistant) {
		var wrap = doc.createElement('div');
		wrap.className = 'mc-ai-msg mc-ai-msg--' + (msg.role === 'user' ? 'user' : 'assistant');

		var bubble = doc.createElement('div');
		bubble.className = 'mc-ai-bubble';

		if (msg.role === 'user') {
			if (msg.imageDataUrl) {
				var img = doc.createElement('img');
				img.className = 'mc-ai-msg-img';
				img.src = msg.imageDataUrl;
				img.alt = 'Uploaded plant diagnostic photo';
				bubble.appendChild(img);
			} else if (msg.hasImage) {
				var note = doc.createElement('span');
				note.className = 'mc-ai-msg-img-note';
				note.textContent = '[Plant photo attached]';
				bubble.appendChild(note);
				bubble.appendChild(doc.createElement('br'));
			}
			var txt = doc.createElement('div');
			txt.textContent = msg.content || 'Analyze this plant photo.';
			bubble.appendChild(txt);
			wrap.appendChild(bubble);
			return wrap;
		}

		var md = doc.createElement('div');
		renderSafeMarkdown(md, msg.content);
		bubble.appendChild(md);
		wrap.appendChild(bubble);

		var pLabel = providerLabel(msg);
		if (pLabel) {
			var meta = doc.createElement('div');
			meta.className = 'mc-ai-meta';
			var badge = doc.createElement('span');
			badge.className = 'mc-ai-meta-badge';
			badge.textContent = pLabel;
			meta.appendChild(badge);
			wrap.appendChild(meta);
		}

		if (Array.isArray(msg.citations) && msg.citations.length) {
			var citWrap = doc.createElement('div');
			citWrap.className = 'mc-ai-citations';
			for (var i = 0; i < msg.citations.length; i++) {
				var c = msg.citations[i];
				if (!c || !c.title) {
					continue;
				}
				var validUrl = isAllowedMistCultureUrl(c.url);
				var citEl = doc.createElement(validUrl ? 'a' : 'span');
				citEl.className = 'mc-ai-citation';
				if (validUrl) {
					citEl.href = c.url;
					citEl.target = '_blank';
					citEl.rel = 'noopener noreferrer';
				}
				var tag = doc.createElement('span');
				tag.className = 'mc-ai-citation-tag';
				tag.textContent = '[' + (i + 1) + '] ' + citationBadgeLabel(c.sourceType);
				var cTitle = doc.createElement('span');
				cTitle.className = 'mc-ai-citation-title';
				cTitle.textContent = c.title;
				citEl.appendChild(tag);
				citEl.appendChild(cTitle);
				citWrap.appendChild(citEl);
			}
			if (citWrap.childNodes.length) {
				wrap.appendChild(citWrap);
			}
		}

		if (isLastAssistant && Array.isArray(msg.followUpQuestions) && msg.followUpQuestions.length) {
			var fuWrap = doc.createElement('div');
			fuWrap.className = 'mc-ai-followups';
			for (var j = 0; j < msg.followUpQuestions.length; j++) {
				(function (fq) {
					if (!fq || typeof fq !== 'string') {
						return;
					}
					var fBtn = doc.createElement('button');
					fBtn.type = 'button';
					fBtn.className = 'mc-ai-followup-btn';
					fBtn.textContent = fq;
					fBtn.addEventListener('click', function () {
						sendPrompt(fq);
					});
					fuWrap.appendChild(fBtn);
				})(msg.followUpQuestions[j]);
			}
			if (fuWrap.childNodes.length) {
				wrap.appendChild(fuWrap);
			}
		}

		return wrap;
	}

	function renderMessages(errorText, showRetry) {
		ui.messages.textContent = '';
		if (!state.messages.length) {
			ui.messages.appendChild(buildWelcomeCard());
		} else {
			var lastAssistantIdx = -1;
			for (var k = state.messages.length - 1; k >= 0; k--) {
				if (state.messages[k].role === 'assistant') {
					lastAssistantIdx = k;
					break;
				}
			}
			for (var i = 0; i < state.messages.length; i++) {
				ui.messages.appendChild(renderMessageNode(state.messages[i], i === lastAssistantIdx));
			}
		}

		if (state.isSending) {
			var typing = doc.createElement('div');
			typing.className = 'mc-ai-typing';
			typing.setAttribute('aria-label', 'MistCulture AI is thinking');
			typing.appendChild(doc.createElement('span'));
			typing.appendChild(doc.createElement('span'));
			typing.appendChild(doc.createElement('span'));
			ui.messages.appendChild(typing);
		}

		if (errorText) {
			var errBox = doc.createElement('div');
			errBox.className = 'mc-ai-error';
			errBox.setAttribute('role', 'alert');
			var errMsgSpan = doc.createElement('span');
			errMsgSpan.className = 'mc-ai-error-text';
			errMsgSpan.textContent = errorText;
			errBox.appendChild(errMsgSpan);
			if (showRetry && state.lastFailed) {
				var retryBtn = doc.createElement('button');
				retryBtn.type = 'button';
				retryBtn.className = 'mc-ai-retry-btn';
				retryBtn.textContent = 'Retry';
				retryBtn.addEventListener('click', function () {
					if (state.isSending || !state.lastFailed) {
						return;
					}
					var prev = state.lastFailed;
					state.lastFailed = null;
					sendPrompt(prev.text, prev);
				});
				errBox.appendChild(retryBtn);
			}
			ui.messages.appendChild(errBox);
		}

		ui.messages.scrollTop = ui.messages.scrollHeight;
	}

	function updateSendState() {
		var hasText = ui.textarea.value.trim().length > 0;
		var hasImg = !!state.stagedImage;
		ui.sendBtn.disabled = state.isSending || (!hasText && !hasImg);
	}

	function autoResizeTextarea() {
		ui.textarea.style.height = 'auto';
		var next = Math.min(120, ui.textarea.scrollHeight);
		ui.textarea.style.height = next + 'px';
	}

	function clearStagedImage() {
		state.stagedImage = null;
		ui.fileInput.value = '';
		ui.attachPreview.hidden = true;
		ui.attachThumb.removeAttribute('src');
		ui.attachInfo.textContent = '';
		updateSendState();
	}

	function encodeCanvasWithinBudget(canvas, width, height) {
		var qualities = [0.82, 0.68];
		for (var i = 0; i < qualities.length; i++) {
			var dataUrl = canvas.toDataURL('image/jpeg', qualities[i]);
			var comma = dataUrl.indexOf(',');
			var b64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
			var bytes = Math.floor(b64.length * 0.75);
			if (bytes <= MAX_IMAGE_BYTES) {
				return { dataUrl: dataUrl, base64: b64, width: width, height: height };
			}
		}
		var scaledW = Math.max(1, Math.round(width * 0.75));
		var scaledH = Math.max(1, Math.round(height * 0.75));
		var smallCanvas = doc.createElement('canvas');
		smallCanvas.width = scaledW;
		smallCanvas.height = scaledH;
		var sCtx = smallCanvas.getContext('2d');
		sCtx.drawImage(canvas, 0, 0, scaledW, scaledH);
		var smallUrl = smallCanvas.toDataURL('image/jpeg', 0.68);
		var sc = smallUrl.indexOf(',');
		return {
			dataUrl: smallUrl,
			base64: sc >= 0 ? smallUrl.slice(sc + 1) : '',
			width: scaledW,
			height: scaledH
		};
	}

	function handleImageFile(file) {
		if (!file) {
			return;
		}
		var validType = /^(image\/jpeg|image\/png|image\/webp)$/i.test(file.type || '')
			|| /\.(jpe?g|png|webp)$/i.test(file.name || '');
		if (!validType) {
			renderMessages('Please upload a JPEG, PNG, or WebP plant photo.');
			return;
		}
		if (file.size > 15 * 1024 * 1024) {
			renderMessages('Please choose an image smaller than 15 MB.');
			return;
		}

		var reader = new FileReader();
		reader.onerror = function () {
			renderMessages('Could not read the selected image file.');
		};
		reader.onload = function () {
			var img = new Image();
			img.onerror = function () {
				renderMessages('Unsupported or corrupted image file.');
			};
			img.onload = function () {
				var w = img.naturalWidth || img.width;
				var h = img.naturalHeight || img.height;
				if (!w || !h) {
					renderMessages('Could not read image dimensions.');
					return;
				}
				var scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h));
				var targetW = Math.max(1, Math.round(w * scale));
				var targetH = Math.max(1, Math.round(h * scale));
				var canvas = doc.createElement('canvas');
				canvas.width = targetW;
				canvas.height = targetH;
				var ctx = canvas.getContext('2d');
				if (!ctx) {
					renderMessages('Browser canvas unavailable for image resizing.');
					return;
				}
				ctx.drawImage(img, 0, 0, targetW, targetH);
				var encoded = encodeCanvasWithinBudget(canvas, targetW, targetH);
				if (!encoded.base64 || Math.floor(encoded.base64.length * 0.75) > MAX_IMAGE_BYTES) {
					renderMessages('Image remained too large after compression. Please try a smaller photo.');
					return;
				}
				state.stagedImage = {
					mimeType: 'image/jpeg',
					base64: encoded.base64,
					dataUrl: encoded.dataUrl,
					name: file.name || 'plant-photo.jpg'
				};
				ui.attachThumb.src = encoded.dataUrl;
				ui.attachInfo.textContent = state.stagedImage.name + ' (' + encoded.width + 'x' + encoded.height + ')';
				ui.attachPreview.hidden = false;
				renderMessages('');
				updateSendState();
			};
			img.src = String(reader.result || '');
		};
		reader.readAsDataURL(file);
	}

	function friendlyError(status, payload) {
		if (status === 429) {
			return 'Rate limit reached (12 questions/minute). Please wait a moment and try again.';
		}
		if (status === 503) {
			return 'Both AI providers are temporarily busy. Please try again in a few seconds.';
		}
		if (payload && payload.error && payload.error.message) {
			return String(payload.error.message);
		}
		return 'Unable to reach MistCulture AI right now. Please check your connection and retry.';
	}

	function sendPrompt(overrideText, retryAttempt) {
		if (state.isSending) {
			return;
		}
		var isRetry = !!(retryAttempt && typeof retryAttempt === 'object');
		var rawText = isRetry ? retryAttempt.text : (typeof overrideText === 'string' ? overrideText : ui.textarea.value);
		var text = String(rawText || '').trim().slice(0, 1500);
		var img = isRetry ? retryAttempt.img : state.stagedImage;

		if (!text && !img) {
			return;
		}

		var apiHistory = isRetry && Array.isArray(retryAttempt.apiHistory)
			? retryAttempt.apiHistory
			: state.messages.slice(-MAX_HISTORY).map(function (m) {
				return {
					role: m.role === 'assistant' ? 'assistant' : 'user',
					content: String(m.content || '').slice(0, 1200)
				};
			});

		var attempt = {
			text: text,
			img: img,
			apiHistory: apiHistory
		};
		state.lastFailed = null;

		if (!isRetry) {
			state.messages.push({
				role: 'user',
				content: text || 'Please analyze this plant photo.',
				imageDataUrl: img ? img.dataUrl : '',
				hasImage: !!img
			});

			if (typeof overrideText !== 'string') {
				ui.textarea.value = '';
				autoResizeTextarea();
			}
			clearStagedImage();
		}

		state.isSending = true;
		updateSendState();
		renderMessages('');

		var bodyObj = {
			message: text,
			history: apiHistory,
			pageContext: {
				url: window.location.href,
				title: doc.title || 'MistCulture',
				toolSlug: cfg.toolSlug || ''
			}
		};
		if (img) {
			bodyObj.image = {
				mimeType: img.mimeType,
				data: img.base64
			};
		}

		var maxAttempts = 3;
		function fetchWithBackoff(attemptNum) {
			var controller = typeof AbortController === 'function' ? new AbortController() : null;
			var timerId = controller ? window.setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS) : 0;
			return fetch(cfg.endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(bodyObj),
				signal: controller ? controller.signal : undefined
			}).then(function (resp) {
				if (timerId) { window.clearTimeout(timerId); }
				if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attemptNum < maxAttempts) {
					return new Promise(function (resolve) { window.setTimeout(resolve, attemptNum * 600); })
						.then(function () { return fetchWithBackoff(attemptNum + 1); });
				}
				return resp;
			}, function (err) {
				if (timerId) { window.clearTimeout(timerId); }
				if (attemptNum < maxAttempts) {
					return new Promise(function (resolve) { window.setTimeout(resolve, attemptNum * 600); })
						.then(function () { return fetchWithBackoff(attemptNum + 1); });
				}
				throw err;
			});
		}

		fetchWithBackoff(1)
			.then(function (resp) {
				return resp.json().catch(function () { return null; }).then(function (data) {
					return { status: resp.status, ok: resp.ok, data: data };
				});
			})
			.then(function (res) {
				state.isSending = false;
				if (!res.ok || !res.data || !res.data.ok) {
					state.lastFailed = attempt;
					if (res.status === 503 || res.status === 502 || res.status === 504) {
						var isBn503 = /[\u0980-\u09FF]/.test(text);
						state.messages.push({
							role: 'assistant',
							content: isBn503
								? 'দুঃখিত, AI সার্ভার এই মুহূর্তে ব্যস্ত আছে। অনুগ্রহ করে কয়েক সেকেন্ড পরে আবার চেষ্টা করুন, অথবা সরাসরি [MistCulture Grow Lab টুলস](https://mistculture.com/tools/) ব্যবহার করুন।'
								: 'MistCulture AI is temporarily busy right now. Please try again in a few seconds, or use our free [MistCulture Grow Lab Calculators](https://mistculture.com/tools/).',
							citations: [{ title: 'MistCulture Grow Lab Tools', url: 'https://mistculture.com/tools/', sourceType: 'tool' }],
							followUpQuestions: []
						});
						renderMessages('', false);
						updateSendState();
						return;
					}
					renderMessages(friendlyError(res.status, res.data), true);
					updateSendState();
					return;
				}
				state.lastFailed = null;
				state.messages.push({
					role: 'assistant',
					content: String(res.data.reply || ''),
					citations: Array.isArray(res.data.citations) ? res.data.citations : [],
					followUpQuestions: Array.isArray(res.data.followUpQuestions) ? res.data.followUpQuestions : []
				});
				saveHistory();
				renderMessages('');
				updateSendState();
			})
			.catch(function () {
				state.isSending = false;
				state.lastFailed = attempt;
				var isBn = /[\u0980-\u09FF]/.test(text);
				state.messages.push({
					role: 'assistant',
					content: isBn
						? 'দুঃখিত, সংযোগে সাময়িক সমস্যা হয়েছে। অনুগ্রহ করে কয়েক সেকেন্ড পরে আবার চেষ্টা করুন, অথবা [MistCulture Grow Lab টুলস](https://mistculture.com/tools/) ব্যবহার করুন।'
						: 'Connection hiccup while reaching MistCulture AI. Please retry in a moment, or use our free [MistCulture Grow Lab Calculators](https://mistculture.com/tools/).',
					citations: [{ title: 'MistCulture Grow Lab Tools', url: 'https://mistculture.com/tools/', sourceType: 'tool' }],
					followUpQuestions: []
				});
				renderMessages('', false);
				updateSendState();
			});
	}

	function buildDrawerDom() {
		root.textContent = '';

		var backdrop = doc.createElement('div');
		backdrop.className = 'mc-ai-backdrop';
		backdrop.addEventListener('click', closeDrawer);

		var drawer = doc.createElement('section');
		drawer.id = 'mc-ai-drawer';
		drawer.className = 'mc-ai-drawer';
		drawer.setAttribute('role', 'dialog');
		drawer.setAttribute('aria-modal', 'true');
		drawer.setAttribute('aria-labelledby', 'mc-ai-title');

		var header = doc.createElement('header');
		header.className = 'mc-ai-header';

		var brand = doc.createElement('div');
		brand.className = 'mc-ai-brand';

		var mark = doc.createElement('span');
		mark.className = 'mc-ai-brand-mark';
		mark.appendChild(svgEl('0 0 24 24', [
			'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z',
			'M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12'
		], 19));

		var brandText = doc.createElement('div');
		brandText.className = 'mc-ai-brand-text';
		var kicker = doc.createElement('span');
		kicker.className = 'mc-ai-kicker';
		kicker.textContent = 'MistCulture Agronomy AI';
		var title = doc.createElement('h2');
		title.id = 'mc-ai-title';
		title.className = 'mc-ai-title';
		title.textContent = 'Grow Assistant & Leaf Diagnostics';
		brandText.appendChild(kicker);
		brandText.appendChild(title);
		brand.appendChild(mark);
		brand.appendChild(brandText);

		var hActions = doc.createElement('div');
		hActions.className = 'mc-ai-header-actions';

		var clearBtn = doc.createElement('button');
		clearBtn.type = 'button';
		clearBtn.className = 'mc-ai-icon-btn';
		clearBtn.setAttribute('aria-label', 'Clear conversation');
		clearBtn.title = 'Clear conversation';
		clearBtn.appendChild(svgEl('0 0 24 24', [
			'M3 6h18',
			'M8 6V4h8v2',
			'M19 6l-1 14H6L5 6'
		], 16));
		clearBtn.addEventListener('click', function () {
			if (state.isSending) {
				return;
			}
			state.messages = [];
			state.lastFailed = null;
			try { window.sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
			clearStagedImage();
			renderMessages('');
		});

		var closeBtn = doc.createElement('button');
		closeBtn.type = 'button';
		closeBtn.className = 'mc-ai-icon-btn';
		closeBtn.setAttribute('aria-label', 'Close AI Grow Assistant');
		closeBtn.appendChild(svgEl('0 0 24 24', ['M18 6 6 18', 'M6 6l12 12'], 18));
		closeBtn.addEventListener('click', closeDrawer);

		hActions.appendChild(clearBtn);
		hActions.appendChild(closeBtn);
		header.appendChild(brand);
		header.appendChild(hActions);

		var messages = doc.createElement('div');
		messages.className = 'mc-ai-messages';
		messages.setAttribute('aria-live', 'polite');

		var composer = doc.createElement('form');
		composer.className = 'mc-ai-composer';
		composer.addEventListener('submit', function (ev) {
			ev.preventDefault();
			sendPrompt();
		});

		var attachPreview = doc.createElement('div');
		attachPreview.className = 'mc-ai-attach-preview';
		attachPreview.hidden = true;

		var attachThumb = doc.createElement('img');
		attachThumb.className = 'mc-ai-attach-thumb';
		attachThumb.alt = 'Plant photo preview';

		var attachInfo = doc.createElement('span');
		attachInfo.className = 'mc-ai-attach-info';

		var attachRemove = doc.createElement('button');
		attachRemove.type = 'button';
		attachRemove.className = 'mc-ai-attach-remove';
		attachRemove.setAttribute('aria-label', 'Remove attached plant photo');
		attachRemove.appendChild(svgEl('0 0 24 24', ['M18 6 6 18', 'M6 6l12 12'], 14));
		attachRemove.addEventListener('click', clearStagedImage);

		attachPreview.appendChild(attachThumb);
		attachPreview.appendChild(attachInfo);
		attachPreview.appendChild(attachRemove);

		var inputRow = doc.createElement('div');
		inputRow.className = 'mc-ai-input-row';

		var fileInput = doc.createElement('input');
		fileInput.type = 'file';
		fileInput.accept = 'image/jpeg,image/png,image/webp';
		fileInput.className = 'mc-ai-file-input';
		fileInput.id = 'mc-ai-photo-input';
		fileInput.addEventListener('change', function () {
			if (fileInput.files && fileInput.files[0]) {
				handleImageFile(fileInput.files[0]);
			}
		});

		var uploadBtn = doc.createElement('button');
		uploadBtn.type = 'button';
		uploadBtn.className = 'mc-ai-upload-btn';
		uploadBtn.setAttribute('aria-label', 'Upload plant photo');
		uploadBtn.title = 'Upload plant photo (JPEG, PNG, WebP)';
		uploadBtn.appendChild(svgEl('0 0 24 24', [
			'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z',
			'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'
		], 18));
		uploadBtn.addEventListener('click', function () {
			fileInput.click();
		});

		var textarea = doc.createElement('textarea');
		textarea.id = 'mc-ai-input';
		textarea.className = 'mc-ai-textarea';
		textarea.rows = 1;
		textarea.maxLength = 1500;
		textarea.placeholder = 'Ask about EC, pH, VPD…';
		textarea.setAttribute('aria-label', 'Ask a hydroponics or agriculture question');
		textarea.addEventListener('input', function () {
			autoResizeTextarea();
			updateSendState();
		});
		textarea.addEventListener('keydown', function (ev) {
			if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
				ev.preventDefault();
				sendPrompt();
			}
		});

		var sendBtn = doc.createElement('button');
		sendBtn.type = 'submit';
		sendBtn.className = 'mc-ai-send-btn';
		sendBtn.disabled = true;
		sendBtn.setAttribute('aria-label', 'Send message');
		sendBtn.appendChild(svgEl('0 0 24 24', ['M22 2 11 13', 'M22 2l-7 20-4-9-9-4 20-7z'], 18));

		inputRow.appendChild(fileInput);
		inputRow.appendChild(uploadBtn);
		inputRow.appendChild(textarea);
		inputRow.appendChild(sendBtn);

		var footnote = doc.createElement('div');
		footnote.className = 'mc-ai-footnote';
		appendDisclaimerContent(footnote);

		composer.appendChild(attachPreview);
		composer.appendChild(inputRow);
		composer.appendChild(footnote);

		drawer.appendChild(header);
		drawer.appendChild(messages);
		drawer.appendChild(composer);

		root.appendChild(backdrop);
		root.appendChild(drawer);

		ui = {
			drawer: drawer,
			messages: messages,
			attachPreview: attachPreview,
			attachThumb: attachThumb,
			attachInfo: attachInfo,
			fileInput: fileInput,
			textarea: textarea,
			sendBtn: sendBtn
		};
	}

	function openDrawer() {
		if (state.isOpen) {
			return;
		}
		state.isOpen = true;
		root.hidden = false;
		launcher.setAttribute('aria-expanded', 'true');
		doc.body.classList.add('mc-ai-open');
		window.requestAnimationFrame(function () {
			root.classList.add('is-open');
			if (ui.textarea) {
				ui.textarea.focus();
			}
		});
	}

	function closeDrawer() {
		if (!state.isOpen) {
			return;
		}
		state.isOpen = false;
		root.classList.remove('is-open');
		launcher.setAttribute('aria-expanded', 'false');
		doc.body.classList.remove('mc-ai-open');
		window.setTimeout(function () {
			if (!state.isOpen) {
				root.hidden = true;
			}
		}, 240);
		launcher.focus();
	}

	function toggleDrawer() {
		if (state.isOpen) {
			closeDrawer();
		} else {
			openDrawer();
		}
	}

	doc.addEventListener('keydown', function (ev) {
		if (ev.key === 'Escape' && state.isOpen) {
			ev.preventDefault();
			closeDrawer();
		}
	});

	state.messages = loadHistory();
	buildDrawerDom();
	renderMessages('');
	updateSendState();

	window.MistCultureChatbot = {
		open: openDrawer,
		close: closeDrawer,
		toggle: toggleDrawer
	};
})();
