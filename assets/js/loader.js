/* MistCulture AI Assistant — Lazy Asset Loader */
(function () {
	'use strict';

	var cfg = window.mcAiAssistantConfig || (window.mistculture && window.mistculture.chatbot) || {};
	if (!cfg.endpoint || !cfg.jsUrl) {
		return;
	}

	window.mistculture = window.mistculture || {};
	window.mistculture.chatbot = Object.assign({}, window.mistculture.chatbot || {}, cfg);

	var loaded = false;
	var loading = false;

	function loadDrawerAssets(autoOpen) {
		if (loaded || loading) {
			return;
		}
		loading = true;

		if (cfg.cssUrl && !document.querySelector('link[data-mc-ai-css="1"]')) {
			var link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = cfg.cssUrl;
			link.setAttribute('data-mc-ai-css', '1');
			document.head.appendChild(link);
		}

		var script = document.createElement('script');
		script.src = cfg.jsUrl;
		script.defer = true;
		script.onload = function () {
			loaded = true;
			loading = false;
			if (autoOpen) {
				var btn = document.getElementById('mc-ai-launcher');
				if (btn) {
					btn.click();
				}
			}
		};
		script.onerror = function () {
			loading = false;
		};
		document.body.appendChild(script);
	}

	function bind() {
		// Deduplicate if an older theme version also rendered #mc-ai-launcher before wp_footer.
		var allLaunchers = document.querySelectorAll('#mc-ai-launcher');
		for (var i = 1; i < allLaunchers.length; i++) {
			allLaunchers[i].parentNode && allLaunchers[i].parentNode.removeChild(allLaunchers[i]);
		}
		var allRoots = document.querySelectorAll('#mc-ai-drawer-root');
		for (var j = 1; j < allRoots.length; j++) {
			allRoots[j].parentNode && allRoots[j].parentNode.removeChild(allRoots[j]);
		}
		var btn = document.getElementById('mc-ai-launcher');
		if (!btn) {
			return;
		}
		var warm = function () { loadDrawerAssets(false); };
		btn.addEventListener('pointerenter', warm, { once: true, passive: true });
		btn.addEventListener('focus', warm, { once: true, passive: true });
		btn.addEventListener('click', function onFirstClick() {
			if (loaded) {
				return;
			}
			btn.removeEventListener('click', onFirstClick);
			loadDrawerAssets(true);
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', bind, { once: true });
	} else {
		bind();
	}
})();
