'use strict';

/**
 * MuseMotion MCP Primitives: Resources, Resource Templates, Prompts, and Schema Sanitizers
 * Shared across stdio and Streamable HTTP MCP transports.
 */

const MCP_RESOURCES = Object.freeze([
  {
    uri: 'musemotion://project',
    name: 'Active After Effects Project',
    description: 'Live metadata and structure of the currently open After Effects project.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://compositions',
    name: 'Compositions List',
    description: 'All compositions in the After Effects project with dimensions, fps, and duration.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://assets',
    name: 'Project Footage & Audio Assets',
    description: 'All footage, audio, image, and solid assets in the After Effects project.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://fonts',
    name: 'Fonts Used in Project',
    description: 'All fonts currently used by text layers across the project.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://effects',
    name: 'Installed After Effects Effects & Plugins',
    description: 'Searchable list of installed built-in and 3rd-party effects in After Effects.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://status',
    name: 'MuseMotion Bridge, Companion & Avatar Status',
    description: 'Live connection status, heartbeat, access mode, capabilities, and avatar state.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://frame/current',
    name: 'Current Composition Frame Image',
    description: 'Live PNG/JPEG image of the active composition at the current playhead time.',
    mimeType: 'image/png'
  },
  {
    uri: 'musemotion://comp/active',
    name: 'Active Composition Info',
    description: 'Metadata and settings of the currently active composition.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://layers/selected',
    name: 'Selected Layers',
    description: 'Currently selected layers in the active composition.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://avatar',
    name: 'Muse Avatar State',
    description: 'Current living avatar state, message, and settings.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://audit',
    name: 'Redacted Command & Audit History',
    description: 'Recent command execution history with all secrets redacted.',
    mimeType: 'application/json'
  },
  {
    uri: 'musemotion://chat/inbox',
    name: 'Panel User Chat Inbox',
    description: 'Pending free-form user chat messages sent from the After Effects MuseMotion panel waiting for AI reply.',
    mimeType: 'application/json'
  }
]);

const MCP_RESOURCE_TEMPLATES = Object.freeze([
  {
    uriTemplate: 'musemotion://comp/{id}',
    name: 'Composition Info',
    description: 'Detailed metadata of composition {id}.',
    mimeType: 'application/json'
  },
  {
    uriTemplate: 'musemotion://comp/{id}/layers',
    name: 'Composition Layers',
    description: 'All layers inside composition {id} with timing, transforms, and text/effect summary.',
    mimeType: 'application/json'
  }
]);

const MCP_PROMPTS = Object.freeze([
  {
    name: 'analyze_and_animate_video',
    description: 'تحلیل بصری و صوتی ویدیو و پیشنهاد/اجرای انیمیشن هوشمند. Inspect project, capture key frames, detect cuts/beats, and animate.',
    arguments: [
      { name: 'compName', description: 'Optional target composition name.', required: false },
      { name: 'goal', description: 'Creative goal in Persian or English.', required: false }
    ]
  },
  {
    name: 'add_logical_zooms',
    description: 'افزودن زوم‌های منطقی و نرم بر اساس ریتم و کات‌های ویدیو با Easy Ease روی Scale و Position.',
    arguments: [
      { name: 'compName', description: 'Optional target composition name.', required: false },
      { name: 'zoomPercent', description: 'Target zoom scale percentage (e.g. 115).', required: false }
    ]
  },
  {
    name: 'sound_design_pass',
    description: 'طراحی صدای همگام با ویدیو: کشف قله‌ها/بیت‌ها، مارکرگذاری، قراردادن SFX با گین و Fade.',
    arguments: [
      { name: 'sfxName', description: 'Audio asset name or path in project.', required: false }
    ]
  },
  {
    name: 'fix_typography_everywhere',
    description: 'یکپارچه‌سازی تایپوگرافی و تغییر فونت در کل پروژه با Dry Run و تأیید کاربر.',
    arguments: [
      { name: 'targetFont', description: 'PostScript font name (e.g. Vazirmatn-Bold).', required: true }
    ]
  },
  {
    name: 'make_intro_animation',
    description: 'ساخت اینترو و انیمیشن متن حرفه‌ای با Bounce و Pop-In و سطوح نور/سایه.',
    arguments: [
      { name: 'headline', description: 'Main title text.', required: true },
      { name: 'font', description: 'Optional PostScript font name.', required: false }
    ]
  },
  {
    name: 'render_and_deliver',
    description: 'آماده‌سازی خروجی رندر و بررسی وضعیت تا تکمیل فایل نهایی.',
    arguments: [
      { name: 'outputPath', description: 'Destination file path inside allowedPaths.', required: true }
    ]
  }
]);

function getPromptMessages(name, args = {}) {
  const compHint = args.compName ? ` in composition "${args.compName}"` : ' in the active composition';
  switch (name) {
    case 'analyze_and_animate_video':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Analyze and animate the video${compHint}. Goal: ${args.goal || 'Enhance visual rhythm and motion polish'}.`,
            'Workflow:',
            '1. Call `get_project_snapshot` and `set_avatar_state` (state="thinking", message="در حال تحلیل پروژه و فریم‌ها…").',
            '2. Call `analyze_scene_cuts` and `detect_audio_peaks_and_beats` to find structural beats.',
            '3. Call `capture_frames` at 3+ representative timestamps so you visually see the footage.',
            '4. Present your plan using `show_plan_in_panel`, then execute edits atomically via `execute_plan` with Easy Ease (`apply_easy_ease`) on Scale and Position.'
          ].join('\n')
        }
      }];
    case 'add_logical_zooms':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Add logical, content-aware zooms${compHint} (target zoom ~${args.zoomPercent || 115}%).`,
            '1. Run `analyze_scene_cuts`, `detect_audio_peaks_and_beats`, and `capture_frames` at 3 timestamps to see the framing.',
            '2. Choose natural zoom timestamps, speeds, and anchor/position targets based on the visual content.',
            '3. Apply Scale & Position keyframes via `execute_plan` and smooth every keyframe with `apply_easy_ease` (influence 33.33–65).'
          ].join('\n')
        }
      }];
    case 'sound_design_pass':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Perform a sound design pass${compHint}. SFX asset: ${args.sfxName || '(discover via list_project_assets)'}.`,
            '1. Call `list_audio_layers` and `list_project_assets` (type="audio").',
            '2. Call `detect_audio_peaks_and_beats` and `analyze_scene_cuts`, then `add_markers_from_beats`.',
            '3. Call `place_sfx_at_times` with tailored `gainDb`, `fadeInSec`, and `fadeOutSec`.'
          ].join('\n')
        }
      }];
    case 'fix_typography_everywhere':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Standardize typography across all compositions to font "${args.targetFont || 'Vazirmatn-Bold'}".`,
            '1. Call `list_fonts_used` and `list_installed_fonts`.',
            '2. Call `replace_font_everywhere` with `dryRun: true` first to inspect all changes.',
            '3. Call `replace_font_everywhere` with `dryRun: false` (which triggers user approval in the panel).'
          ].join('\n')
        }
      }];
    case 'make_intro_animation':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Create a clean intro title animation for "${args.headline || 'MuseMotion'}"${args.font ? ` using font "${args.font}"` : ''}${compHint}.`,
            '1. Call `create_text_layer` and `set_layer_anchor` (centerAnchor=true).',
            '2. Call `apply_animation_preset` with `preset: "pop"` or `"bounce"`, or `animate_text_in` (style="pop").',
            '3. Capture a frame via `capture_frame` to visually verify alignment and contrast.'
          ].join('\n')
        }
      }];
    case 'render_and_deliver':
      return [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Render and deliver${compHint} to "${args.outputPath || ''}".`,
            '1. Call `export_comp_as_video` with `dryRun: true` first, then `dryRun: false` (requires user approval).',
            '2. Poll `get_render_status` until finished and report the verified output file.'
          ].join('\n')
        }
      }];
    default:
      return null;
  }
}

function sanitizeJsonSchemaForMcp(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  const clone = JSON.parse(JSON.stringify(schema));
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'color') {
      delete node.type;
      node.description = (node.description ? node.description + ' ' : '') + 'Color as [r,g,b] (0..1 or 0..255) or "#RRGGBB".';
    } else if (node.type === 'audio_levels') {
      delete node.type;
      node.description = (node.description ? node.description + ' ' : '') + 'Audio level in dB (number) or [leftDb, rightDb].';
    } else if (node.type === 'ae_value') {
      delete node.type;
      node.description = (node.description ? node.description + ' ' : '') + 'Number, boolean, string, or array of numbers.';
    } else if (node.type === 'effect_chain') {
      node.type = 'array';
      node.items = { type: 'object' };
    } else if (node.type === 'leading_value') {
      delete node.type;
      node.description = (node.description ? node.description + ' ' : '') + 'Leading number (0..5000) or "auto".';
    }
    if (node.properties && typeof node.properties === 'object') {
      for (const prop of Object.values(node.properties)) walk(prop);
    }
    if (node.items) walk(node.items);
  }
  walk(clone);
  return clone;
}

function buildToolAnnotations(tool) {
  const isReadOnly = !tool.mutating;
  const isDestructive = Boolean(
    tool.mutating && (
      tool.requiresApproval ||
      tool.accessLevel === 'full_access' ||
      tool.name.startsWith('delete_') ||
      tool.name.startsWith('remove_') ||
      tool.name === 'collect_files' ||
      tool.name === 'start_render'
    )
  );
  return {
    readOnlyHint: isReadOnly,
    destructiveHint: isDestructive,
    idempotentHint: Boolean(tool.idempotent),
    openWorldHint: false
  };
}

module.exports = {
  MCP_RESOURCES,
  MCP_RESOURCE_TEMPLATES,
  MCP_PROMPTS,
  getPromptMessages,
  sanitizeJsonSchemaForMcp,
  buildToolAnnotations
};
