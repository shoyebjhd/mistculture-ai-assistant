<?php
/**
 * Plugin Name:       MistCulture AI Assistant
 * Plugin URI:        https://mistculture.com/
 * Description:       Standalone theme-independent floating AI Agronomy & Plant Vision Assistant for MistCulture. Lazy-loads UI assets and connects directly to a zero-cost Cloudflare Worker (Vectorize RAG + Gemini free tier + Workers AI fallback).
 * Version:           1.0.1
 * Requires at least: 6.4
 * Requires PHP:      8.1
 * Author:            Abdullah Al Shoyeb
 * Author URI:        https://mistculture.com/about/
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       mistculture-ai-assistant
 *
 * @package MistCultureAiAssistant
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MC_AI_ASSISTANT_VERSION', '1.0.1' );
define( 'MC_AI_ASSISTANT_PATH', plugin_dir_path( __FILE__ ) );
define( 'MC_AI_ASSISTANT_URL', plugin_dir_url( __FILE__ ) );
define( 'MC_AI_ASSISTANT_DEFAULT_ORIGIN', 'https://mistculture-chatbot.mistculture-chatbot-worker.workers.dev' );

/**
 * Resolve the configured MistCulture Worker endpoint URL.
 */
function mc_ai_assistant_get_endpoint(): string {
	$origin = defined( 'MISTCULTURE_CHATBOT_ORIGIN' ) && '' !== trim( (string) MISTCULTURE_CHATBOT_ORIGIN )
		? (string) MISTCULTURE_CHATBOT_ORIGIN
		: MC_AI_ASSISTANT_DEFAULT_ORIGIN;
	$default = rtrim( $origin, '/' ) . '/api/chat';
	$saved   = trim( (string) get_option( 'mc_chatbot_endpoint', '' ) );
	$ep      = '' !== $saved ? $saved : $default;
	return (string) apply_filters( 'mc_chatbot_endpoint', $ep );
}

/**
 * Detect active MistCulture Grow Lab tool slug when on a single tool page.
 */
function mc_ai_assistant_current_tool_slug(): string {
	if ( function_exists( 'is_singular' ) && is_singular( 'mistculture_tool' ) ) {
		$obj = get_queried_object();
		if ( $obj instanceof WP_Post && ! empty( $obj->post_name ) ) {
			return sanitize_title( $obj->post_name );
		}
		return sanitize_title( (string) get_query_var( 'mistculture_tool', '' ) );
	}
	return '';
}

/**
 * Enqueue lightweight launcher styles & lazy-loader script (zero render-blocking drawer payload).
 */
function mc_ai_assistant_enqueue_assets(): void {
	if ( is_admin() || ( function_exists( 'is_embed' ) && is_embed() ) ) {
		return;
	}
	if ( function_exists( 'get_query_var' ) && '' !== (string) get_query_var( 'mcore_embed' ) ) {
		return;
	}

	wp_register_script(
		'mc-ai-assistant-loader',
		MC_AI_ASSISTANT_URL . 'assets/js/loader.js',
		array(),
		MC_AI_ASSISTANT_VERSION,
		true
	);
	wp_enqueue_script( 'mc-ai-assistant-loader' );

	$use_min = ! ( defined( 'SCRIPT_DEBUG' ) && SCRIPT_DEBUG );
	$css_rel = $use_min && is_readable( MC_AI_ASSISTANT_PATH . 'assets/css/chatbot.min.css' )
		? 'assets/css/chatbot.min.css'
		: 'assets/css/chatbot.css';
	$js_rel  = $use_min && is_readable( MC_AI_ASSISTANT_PATH . 'assets/js/chatbot.min.js' )
		? 'assets/js/chatbot.min.js'
		: 'assets/js/chatbot.js';

	$config = array(
		'endpoint' => esc_url_raw( mc_ai_assistant_get_endpoint() ),
		'cssUrl'   => esc_url_raw( MC_AI_ASSISTANT_URL . $css_rel . '?ver=' . MC_AI_ASSISTANT_VERSION ),
		'jsUrl'    => esc_url_raw( MC_AI_ASSISTANT_URL . $js_rel . '?ver=' . MC_AI_ASSISTANT_VERSION ),
		'toolSlug' => mc_ai_assistant_current_tool_slug(),
	);

	wp_localize_script( 'mc-ai-assistant-loader', 'mcAiAssistantConfig', $config );

	// Minimal floating launcher CSS so button renders cleanly before drawer assets lazy-load.
	wp_register_style( 'mc-ai-assistant-launcher', false, array(), MC_AI_ASSISTANT_VERSION );
	wp_enqueue_style( 'mc-ai-assistant-launcher' );
	// Remove built-in theme duplicate launcher if theme has not yet been updated to v2.7.30+.
	wp_add_inline_style(
		'mc-ai-assistant-launcher',
		'.mc-ai-launcher{position:fixed;right:1.25rem;bottom:1.25rem;z-index:9990;display:inline-flex;align-items:center;gap:.45rem;height:42px;padding:0 1rem;border:1px solid rgba(212,176,106,.45);border-radius:999px;background:#102A22;color:#F8F5EE;font:600 .85rem/1 system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(16,42,34,.28);transition:transform .16s ease,background-color .16s ease}.mc-ai-launcher:hover{transform:translateY(-2px);background:#173B30}.mc-ai-launcher__icon{display:inline-flex;color:#D4B06A}.mc-ai-drawer-root[hidden]{display:none}@media(max-width:640px){.mc-ai-launcher{right:1rem;bottom:1rem;height:42px;padding:0 .9rem}}'
	);
}
add_action( 'wp_enqueue_scripts', 'mc_ai_assistant_enqueue_assets', 20 );

/**
 * Render floating launcher button & lazy drawer mount point in wp_footer.
 */
function mc_ai_assistant_render_launcher(): void {
	if ( is_admin() || ( function_exists( 'is_embed' ) && is_embed() ) ) {
		return;
	}
	if ( function_exists( 'get_query_var' ) && '' !== (string) get_query_var( 'mcore_embed' ) ) {
		return;
	}
	?>
	<button
		type="button"
		id="mc-ai-launcher"
		class="mc-ai-launcher"
		aria-label="<?php esc_attr_e( 'Ask MistCulture AI Grow Assistant', 'mistculture-ai-assistant' ); ?>"
		aria-expanded="false"
		aria-controls="mc-ai-drawer"
	>
		<span class="mc-ai-launcher__icon" aria-hidden="true">
			<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/>
				<path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>
				<path d="M7 4v3M5.5 5.5h3"/>
			</svg>
		</span>
		<span class="mc-ai-launcher__label"><?php esc_html_e( 'Ask AI', 'mistculture-ai-assistant' ); ?></span>
	</button>
	<div id="mc-ai-drawer-root" class="mc-ai-drawer-root" hidden></div>
	<?php
}
add_action( 'wp_footer', 'mc_ai_assistant_render_launcher', 15 );

/**
 * Lightweight Settings -> MistCulture AI admin page for endpoint configuration.
 */
function mc_ai_assistant_register_settings(): void {
	register_setting(
		'mc_ai_assistant_settings',
		'mc_chatbot_endpoint',
		array(
			'type'              => 'string',
			'sanitize_callback' => 'esc_url_raw',
			'default'           => rtrim( MC_AI_ASSISTANT_DEFAULT_ORIGIN, '/' ) . '/api/chat',
		)
	);

	add_options_page(
		__( 'MistCulture AI Assistant', 'mistculture-ai-assistant' ),
		__( 'MistCulture AI', 'mistculture-ai-assistant' ),
		'manage_options',
		'mistculture-ai-assistant',
		'mc_ai_assistant_render_settings_page'
	);
}
add_action( 'admin_menu', 'mc_ai_assistant_register_settings' );

function mc_ai_assistant_render_settings_page(): void {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$endpoint = mc_ai_assistant_get_endpoint();
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'MistCulture AI Assistant', 'mistculture-ai-assistant' ); ?></h1>
		<p><?php esc_html_e( 'Standalone zero-cost AI Agronomy & Plant Vision Assistant widget backed by your Cloudflare Worker (Vectorize RAG + Gemini free tier + Workers AI fallback).', 'mistculture-ai-assistant' ); ?></p>
		<form method="post" action="options.php">
			<?php settings_fields( 'mc_ai_assistant_settings' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row">
						<label for="mc_chatbot_endpoint"><?php esc_html_e( 'Chat API Endpoint URL', 'mistculture-ai-assistant' ); ?></label>
					</th>
					<td>
						<input
							name="mc_chatbot_endpoint"
							id="mc_chatbot_endpoint"
							type="url"
							value="<?php echo esc_attr( $endpoint ); ?>"
							class="regular-text code"
							placeholder="https://mistculture-chatbot.mistculture-chatbot-worker.workers.dev/api/chat"
						/>
						<p class="description">
							<?php esc_html_e( 'Leave blank or use the default Cloudflare Worker /api/chat endpoint. Filterable via mc_chatbot_endpoint.', 'mistculture-ai-assistant' ); ?>
						</p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}
