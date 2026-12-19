'use strict';

const { validateSafePath, validateJsonSafety } = require('./security');
const { normalizeAccessMode } = require('./scopes');
const { TOOL_EXTENSIONS } = require('./tool-extensions');

const VALID_SCOPES = [
  'selected_layers',
  'active_composition',
  'all_compositions',
  'layers_matching_name',
  'text_layers_only'
];

const VALID_ALIGNMENTS = [
  'left',
  'center',
  'right',
  'full_left',
  'full_center',
  'full_right',
  'full'
];

const VALID_AVATAR_STATES = [
  'idle',
  'present',
  'greeting',
  'listening',
  'looking',
  'thinking',
  'talking',
  'working',
  'loading',
  'moving_cursor',
  'clicking',
  'dragging',
  'typing',
  'waiting_approval',
  'approval',
  'happy',
  'excited',
  'surprised',
  'confused',
  'sleepy',
  'offline',
  'paused',
  'emergency_stopped',
  'love',
  'grumpy',
  'sad',
  'error',
  'success'
];

const VALID_AVATAR_REACTIONS = [
  'greeting',
  'happy',
  'excited',
  'surprised',
  'confused',
  'love',
  'grumpy',
  'sad',
  'success'
];

const SAFE_EXPRESSION_TEMPLATES = Object.freeze([
  'wiggle',
  'loop_out',
  'smooth_bounce',
  'posterize_time',
  'inertia_overshoot'
]);

const FORBIDDEN_EXPRESSION_PATTERNS = [
  /\beval\s*\(/i,
  /\bFunction\s*\(/,
  /\bsystem\s*\./i,
  /\bcallSystem\b/i,
  /\bapp\s*\.\s*executeCommand\b/i,
  /\$\s*\.\s*evalFile\b/i,
  /\bnew\s+File\s*\(/i,
  /\bnew\s+Folder\s*\(/i,
  /\bSocket\b/,
  /\bwhile\s*\(\s*true\s*\)/i,
  /\bfor\s*\(\s*;\s*;\s*\)/
];

const SCOPE_PROPERTIES = {
  scope: { type: 'string', enum: VALID_SCOPES, description: 'Target scope for the operation.' },
  compId: { type: 'number', minimum: 1, maximum: 1000000000, description: 'Optional composition numeric ID.' },
  compName: { type: 'string', minLength: 1, maxLength: 300, description: 'Optional composition name.' },
  namePattern: { type: 'string', minLength: 1, maxLength: 300, description: 'Layer name pattern when scope is layers_matching_name.' },
  matchMode: { type: 'string', enum: ['contains', 'exact', 'startsWith'], description: 'Pattern match mode.' },
  includeAllComps: { type: 'boolean', description: 'Search all compositions when using name or text-only scope.' },
  dryRun: { type: 'boolean', description: 'Preview changes without mutating After Effects project.' }
};

const TARGET_LAYER_PROPERTIES = {
  compId: { type: 'number', minimum: 1, maximum: 1000000000 },
  compName: { type: 'string', minLength: 1, maxLength: 300 },
  layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
  layerName: { type: 'string', minLength: 1, maxLength: 300 },
  dryRun: { type: 'boolean' }
};

const TOOL_CATALOG = {
  // === 1. Read & Inspection Tools ===
  get_project_info: {
    name: 'get_project_info',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'Read metadata about the currently open After Effects project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  list_compositions: {
    name: 'list_compositions',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'List all compositions in the After Effects project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  get_composition_info: {
    name: 'get_composition_info',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'Get detailed properties of the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  open_composition: {
    name: 'open_composition',
    category: 'read',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'Open an existing composition in the After Effects timeline viewer.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  list_layers: {
    name: 'list_layers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'List layers matching a scope (default: active_composition).',
    inputSchema: { type: 'object', properties: { ...SCOPE_PROPERTIES }, additionalProperties: false }
  },
  get_layer_info: {
    name: 'get_layer_info',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'Inspect transform, effects, masks, audio, and text summary for a specific layer.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  list_text_layers: {
    name: 'list_text_layers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'List all text layers and their typography properties across a scope.',
    inputSchema: { type: 'object', properties: { ...SCOPE_PROPERTIES }, additionalProperties: false }
  },
  list_fonts_used: {
    name: 'list_fonts_used',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'List unique PostScript font names used in text layers across a scope.',
    inputSchema: { type: 'object', properties: { ...SCOPE_PROPERTIES }, additionalProperties: false }
  },
  get_selected_layers: {
    name: 'get_selected_layers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'Return currently selected layers in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  get_current_time: {
    name: 'get_current_time',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'Get the current playhead time, frame number, and timecode.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  set_current_time: {
    name: 'set_current_time',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['composition:read', 'layer:edit'],
    mutating: false,
    idempotent: true,
    description: 'Move the composition playhead to a specific time in seconds.',
    inputSchema: {
      type: 'object',
      required: ['time'],
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        time: { type: 'number', minimum: 0, maximum: 86400 }
      },
      additionalProperties: false
    }
  },
  set_work_area: {
    name: 'set_work_area',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set composition work area start and duration in seconds.',
    inputSchema: {
      type: 'object',
      required: ['start', 'duration'],
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        start: { type: 'number', minimum: 0, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  add_marker: {
    name: 'add_marker',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'Add a composition or layer marker at a given time.',
    inputSchema: {
      type: 'object',
      required: ['comment'],
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 },
        time: { type: 'number', minimum: 0, maximum: 86400 },
        comment: { type: 'string', minLength: 1, maxLength: 500 },
        duration: { type: 'number', minimum: 0, maximum: 3600 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  list_markers: {
    name: 'list_markers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'List markers on the active/specified composition or layer.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  capture_current_frame: {
    name: 'capture_current_frame',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'Render the active composition at current (or given) time to a temporary PNG image.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        time: { type: 'number', minimum: 0, maximum: 86400 }
      },
      additionalProperties: false
    }
  },

  // === 2. Audio & Asset Tools ===
  list_project_assets: {
    name: 'list_project_assets',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'List project assets/footage items with optional type (audio/video/image/comp/solid) and name search filtering.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['all', 'audio', 'video', 'image', 'comp', 'solid', 'folder'] },
        audioOnly: { type: 'boolean' },
        search: { type: 'string', maxLength: 200 },
        limit: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  add_audio_layer: {
    name: 'add_audio_layer',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['audio:edit'],
    mutating: true,
    idempotent: false,
    description: 'Add an existing project audio asset into an existing composition with exact timing, dB levels, and optional fades (never creates a new composition).',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        assetId: { type: 'number', minimum: 1 },
        assetName: { type: 'string', minLength: 1, maxLength: 300 },
        name: { type: 'string', minLength: 1, maxLength: 255 },
        startTime: { type: 'number', minimum: -3600, maximum: 86400 },
        inPoint: { type: 'number', minimum: 0, maximum: 86400 },
        outPoint: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        audioLevelsDb: { type: 'audio_levels' },
        fadeInSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeOutSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeFloorDb: { type: 'number', minimum: -96, maximum: 0 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  duplicate_layer_at_time: {
    name: 'duplicate_layer_at_time',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit', 'audio:edit'],
    mutating: true,
    idempotent: false,
    description: 'Duplicate an existing layer inside its composition and place the copy at an exact timeline start/in/out position with optional rename and audio levels.',
    inputSchema: {
      type: 'object',
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        newName: { type: 'string', minLength: 1, maxLength: 255 },
        startTime: { type: 'number', minimum: -3600, maximum: 86400 },
        inPoint: { type: 'number', minimum: 0, maximum: 86400 },
        outPoint: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        audioLevelsDb: { type: 'audio_levels' },
        fadeInSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeOutSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeFloorDb: { type: 'number', minimum: -96, maximum: 0 },
        preserveTrimOffset: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_layer_timing: {
    name: 'set_layer_timing',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Adjust startTime, inPoint, outPoint, or shiftSeconds of a layer cleanly in one Undo Group.',
    inputSchema: {
      type: 'object',
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        startTime: { type: 'number', minimum: -3600, maximum: 86400 },
        inPoint: { type: 'number', minimum: 0, maximum: 86400 },
        outPoint: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        shiftSeconds: { type: 'number', minimum: -3600, maximum: 3600 }
      },
      additionalProperties: false
    }
  },
  set_audio_levels: {
    name: 'set_audio_levels',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['audio:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set Audio Levels in dB (scalar or [L, R]) on an audio layer with optional fade-in/fade-out keyframes.',
    inputSchema: {
      type: 'object',
      required: ['levelsDb'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        levelsDb: { type: 'audio_levels' },
        atTime: { type: 'number', minimum: 0, maximum: 86400 },
        fadeInSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeOutSec: { type: 'number', minimum: 0, maximum: 60 },
        fadeFloorDb: { type: 'number', minimum: -96, maximum: 0 },
        clearExistingKeyframes: { type: 'boolean' },
        easyEase: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  get_audio_layer_info: {
    name: 'get_audio_layer_info',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'Inspect source asset, timing (start/in/out), audioEnabled, and Audio Levels dB + keyframes for a layer.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },

  // === 3. Text & Font Tools ===
  set_font: {
    name: 'set_font',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    sensitive: (args) => args.scope === 'all_compositions',
    description: 'Change the font (PostScript name, e.g. Vazirmatn-Bold) of target text layers.',
    inputSchema: {
      type: 'object',
      required: ['font'],
      properties: {
        ...SCOPE_PROPERTIES,
        font: { type: 'string', minLength: 1, maxLength: 200 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_font_size: {
    name: 'set_font_size',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    sensitive: (args) => args.scope === 'all_compositions',
    description: 'Set font size on target text layers.',
    inputSchema: {
      type: 'object',
      required: ['fontSize'],
      properties: {
        ...SCOPE_PROPERTIES,
        fontSize: { type: 'number', exclusiveMinimum: 0, maximum: 5000 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_text_color: {
    name: 'set_text_color',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    sensitive: (args) => args.scope === 'all_compositions',
    description: 'Set fill color on target text layers (#RRGGBB or [r,g,b]).',
    inputSchema: {
      type: 'object',
      required: ['color'],
      properties: {
        ...SCOPE_PROPERTIES,
        color: { type: 'color', description: 'Hex #RRGGBB or RGB array [r, g, b].' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  replace_text: {
    name: 'replace_text',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    sensitive: (args) => args.scope === 'all_compositions' || args.mode === 'set_text',
    description: 'Replace text content on target text layers (substring or full replacement).',
    inputSchema: {
      type: 'object',
      required: ['replaceWith'],
      properties: {
        ...SCOPE_PROPERTIES,
        mode: { type: 'string', enum: ['substring', 'set_text'] },
        searchText: { type: 'string', maxLength: 5000 },
        replaceWith: { type: 'string', maxLength: 10000 },
        matchCase: { type: 'boolean' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_text_alignment: {
    name: 'set_text_alignment',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set paragraph alignment on target text layers.',
    inputSchema: {
      type: 'object',
      required: ['alignment'],
      properties: {
        ...SCOPE_PROPERTIES,
        alignment: { type: 'string', enum: VALID_ALIGNMENTS },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_tracking: {
    name: 'set_tracking',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set character tracking on target text layers.',
    inputSchema: {
      type: 'object',
      required: ['tracking'],
      properties: {
        ...SCOPE_PROPERTIES,
        tracking: { type: 'number', minimum: -1000, maximum: 5000 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_leading: {
    name: 'set_leading',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set line leading (numeric or autoLeading=true) on target text layers.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SCOPE_PROPERTIES,
        leading: { type: 'leading_value', description: 'Numeric leading (0..5000) or "auto".' },
        autoLeading: { type: 'boolean' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },

  // === 4. Layer Tools ===
  create_text_layer: {
    name: 'create_text_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit', 'text:edit'],
    mutating: true,
    idempotent: false,
    description: 'Create a new text layer in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        text: { type: 'string', maxLength: 10000 },
        name: { type: 'string', maxLength: 255 },
        font: { type: 'string', maxLength: 200 },
        fontSize: { type: 'number', exclusiveMinimum: 0, maximum: 5000 },
        color: { type: 'color' },
        position: { type: 'array', items: { type: 'number', minimum: -100000, maximum: 100000 }, minItems: 2, maxItems: 3 },
        startTime: { type: 'number', minimum: -3600, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_solid_layer: {
    name: 'create_solid_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'Create a new solid layer in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        name: { type: 'string', maxLength: 255 },
        color: { type: 'color' },
        width: { type: 'number', minimum: 1, maximum: 30000 },
        height: { type: 'number', minimum: 1, maximum: 30000 },
        pixelAspect: { type: 'number', exclusiveMinimum: 0, maximum: 10 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_shape_layer: {
    name: 'create_shape_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'Create a new shape layer (rectangle, ellipse, or empty).',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        name: { type: 'string', maxLength: 255 },
        shape: { type: 'string', enum: ['rectangle', 'ellipse', 'empty'] },
        size: { type: 'array', items: { type: 'number', minimum: 1, maximum: 30000 }, minItems: 2, maxItems: 2 },
        roundness: { type: 'number', minimum: 0, maximum: 5000 },
        fillColor: { type: 'color' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  duplicate_layer: {
    name: 'duplicate_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'Duplicate target or selected layer(s) with optional new name, timeline position (startTime/inPoint/outPoint), and audioLevelsDb.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        newName: { type: 'string', maxLength: 255 },
        startTime: { type: 'number', minimum: -3600, maximum: 86400 },
        inPoint: { type: 'number', minimum: 0, maximum: 86400 },
        outPoint: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        audioLevelsDb: { type: 'audio_levels' }
      },
      additionalProperties: false
    }
  },
  rename_layer: {
    name: 'rename_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Rename target or scoped layer(s).',
    inputSchema: {
      type: 'object',
      required: ['newName'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        newName: { type: 'string', minLength: 1, maxLength: 255 }
      },
      additionalProperties: false
    }
  },
  reorder_layer: {
    name: 'reorder_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Change layer stacking order (moveToBeginning, moveToEnd, moveBeforeIndex, or moveAfterIndex).',
    inputSchema: {
      type: 'object',
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        position: { type: 'string', enum: ['beginning', 'end'] },
        beforeIndex: { type: 'number', minimum: 1, maximum: 50000 },
        afterIndex: { type: 'number', minimum: 1, maximum: 50000 }
      },
      additionalProperties: false
    }
  },
  set_layer_position: {
    name: 'set_layer_position',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set Position [x, y] or [x, y, z] on target layers.',
    inputSchema: {
      type: 'object',
      required: ['position'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        position: { type: 'array', items: { type: 'number', minimum: -100000, maximum: 100000 }, minItems: 2, maxItems: 3 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_scale: {
    name: 'set_layer_scale',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set Scale [sx, sy] or [sx, sy, sz] percentage on target layers.',
    inputSchema: {
      type: 'object',
      required: ['scale'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        scale: { type: 'array', items: { type: 'number', minimum: -10000, maximum: 10000 }, minItems: 2, maxItems: 3 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_rotation: {
    name: 'set_layer_rotation',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set Z Rotation in degrees on target layers.',
    inputSchema: {
      type: 'object',
      required: ['rotation'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        rotation: { type: 'number', minimum: -360000, maximum: 360000 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_opacity: {
    name: 'set_layer_opacity',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set Opacity (0..100) on target layers.',
    inputSchema: {
      type: 'object',
      required: ['opacity'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        opacity: { type: 'number', minimum: 0, maximum: 100 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_visibility: {
    name: 'set_layer_visibility',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Enable or disable visibility (eye switch) on target layers.',
    inputSchema: {
      type: 'object',
      required: ['visible'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        visible: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_layer_solo: {
    name: 'set_layer_solo',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set solo switch on target layers.',
    inputSchema: {
      type: 'object',
      required: ['solo'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        solo: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_layer_shy: {
    name: 'set_layer_shy',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set shy switch on target layers.',
    inputSchema: {
      type: 'object',
      required: ['shy'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        shy: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_layer_lock: {
    name: 'set_layer_lock',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    sensitive: (args) => args.locked === false,
    description: 'Lock or unlock target layers (unlocking requires approval).',
    inputSchema: {
      type: 'object',
      required: ['locked'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        locked: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  delete_layer: {
    name: 'delete_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    sensitive: true,
    irreversible: false,
    destructive: true,
    idempotent: false,
    description: 'Delete target layer(s) with mandatory human approval (supports Dry Run and single Undo Group).',
    inputSchema: {
      type: 'object',
      properties: {
        ...TARGET_LAYER_PROPERTIES
      },
      additionalProperties: false
    }
  },
  precompose_layers: {
    name: 'precompose_layers',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    sensitive: true,
    idempotent: false,
    description: 'Pre-compose selected or specified layer indices into a nested composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        layerIndices: { type: 'array', items: { type: 'number', minimum: 1, maximum: 50000 }, maxItems: 200 },
        name: { type: 'string', minLength: 1, maxLength: 255 },
        moveAllAttributes: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 5. Effects & Animation Tools ===
  add_effect: {
    name: 'add_effect',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'Add an effect by matchName or display name to target layers.',
    inputSchema: {
      type: 'object',
      required: ['effectName'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        effectName: { type: 'string', minLength: 1, maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  set_effect_property: {
    name: 'set_effect_property',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'Set a property value inside an effect on a layer.',
    inputSchema: {
      type: 'object',
      required: ['effectName', 'propertyName', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        propertyName: { type: 'string', minLength: 1, maxLength: 200 },
        value: { type: 'ae_value' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  apply_expression_template: {
    name: 'apply_expression_template',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'Apply a reviewed, parameterized expression template (wiggle, loop_out, smooth_bounce, posterize_time, inertia_overshoot).',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'template'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        template: { type: 'string', enum: SAFE_EXPRESSION_TEMPLATES },
        frequency: { type: 'number', minimum: 0.01, maximum: 120 },
        amplitude: { type: 'number', minimum: 0, maximum: 5000 },
        loopType: { type: 'string', enum: ['cycle', 'pingpong', 'offset', 'continue'] },
        fps: { type: 'number', minimum: 1, maximum: 120 }
      },
      additionalProperties: false
    }
  },
  add_expression: {
    name: 'add_expression',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    sensitive: true, // Expressions are executable code: always require approval!
    idempotent: true,
    description: 'Set a custom After Effects expression on a property path (elevated safeguard: requires approval and static safety checks).',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'expression'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        expression: { type: 'string', minLength: 1, maxLength: 4000 }
      },
      additionalProperties: false
    }
  },
  remove_expression: {
    name: 'remove_expression',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    sensitive: true,
    idempotent: true,
    description: 'Remove an existing expression from a property path on target layers.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  add_keyframe: {
    name: 'add_keyframe',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'Add a keyframe at a given time (or current comp time) on a layer property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        time: { type: 'number', minimum: 0, maximum: 86400 },
        value: { type: 'ae_value' }
      },
      additionalProperties: false
    }
  },
  set_keyframe_value: {
    name: 'set_keyframe_value',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'Update the value of an existing keyframe by index or nearest time.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        keyIndex: { type: 'number', minimum: 1, maximum: 10000 },
        time: { type: 'number', minimum: 0, maximum: 86400 },
        value: { type: 'ae_value' }
      },
      additionalProperties: false
    }
  },
  apply_easy_ease: {
    name: 'apply_easy_ease',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'Apply Bezier Easy Ease temporal easing to keyframes on a property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        keyIndices: { type: 'array', items: { type: 'number', minimum: 1, maximum: 10000 }, maxItems: 500 },
        influence: { type: 'number', minimum: 0.1, maximum: 100 }
      },
      additionalProperties: false
    }
  },
  list_installed_effects: {
    name: 'list_installed_effects',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'List installed built-in and 3rd-party After Effects plugins/effects (name, matchName, category).',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', maxLength: 200 },
        category: { type: 'string', maxLength: 200 },
        limit: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  inspect_effect_parameters: {
    name: 'inspect_effect_parameters',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'Inspect all parameters of an effect on a layer or probe any installed 3rd-party plugin by matchName.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        effectName: { type: 'string', maxLength: 200 },
        probeEffectName: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  apply_effect_chain: {
    name: 'apply_effect_chain',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'Apply multiple built-in or 3rd-party effects and their property values in a single Undo Group.',
    inputSchema: {
      type: 'object',
      required: ['effects'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', maxLength: 300 },
        effects: { type: 'effect_chain', minItems: 1, maxItems: 20 }
      },
      additionalProperties: false
    }
  },

  // === 6. Project, Checkpoint & Render Tools ===
  save_project_copy: {
    name: 'save_project_copy',
    category: 'render',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['project:save'],
    mutating: true,
    sensitive: false,
    idempotent: false,
    description: 'Create a non-overwriting timestamped checkpoint/backup copy of the open After Effects project inside an approved directory.',
    inputSchema: {
      type: 'object',
      required: ['directory'],
      properties: {
        directory: { type: 'string', minLength: 1, maxLength: 500 },
        label: { type: 'string', maxLength: 80 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  save_project: {
    name: 'save_project',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['project:save'],
    mutating: true,
    sensitive: true,
    irreversible: true,
    idempotent: true,
    description: 'Save the open After Effects project (never silently overwrites a different existing file unless allowOverwrite=true + approved).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', maxLength: 500 },
        allowOverwrite: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  list_render_queue: {
    name: 'list_render_queue',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'List current items in the After Effects Render Queue.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  add_to_render_queue: {
    name: 'add_to_render_queue',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    sensitive: false,
    idempotent: false,
    description: 'Add a composition to the After Effects Render Queue.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number', minimum: 1 },
        compName: { type: 'string', maxLength: 300 },
        renderSettingsTemplate: { type: 'string', maxLength: 200 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_render_output: {
    name: 'set_render_output',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    sensitive: true,
    irreversible: true,
    idempotent: true,
    description: 'Configure output file path inside approved directories (refuses silent overwrite unless allowOverwrite=true).',
    inputSchema: {
      type: 'object',
      required: ['outputPath'],
      properties: {
        renderQueueIndex: { type: 'number', minimum: 1, maximum: 500 },
        outputModuleIndex: { type: 'number', minimum: 1, maximum: 50 },
        outputPath: { type: 'string', minLength: 1, maxLength: 500 },
        outputModuleTemplate: { type: 'string', maxLength: 200 },
        allowOverwrite: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  remove_render_queue_item: {
    name: 'remove_render_queue_item',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    sensitive: true,
    idempotent: false,
    description: 'Remove an item from the Render Queue (requires approval).',
    inputSchema: {
      type: 'object',
      required: ['renderQueueIndex'],
      properties: {
        renderQueueIndex: { type: 'number', minimum: 1, maximum: 500 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  start_render: {
    name: 'start_render',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    sensitive: true,
    irreversible: true,
    destructive: true,
    idempotent: false,
    description: 'Start rendering queued items in Render Queue (always requires explicit approval).',
    inputSchema: {
      type: 'object',
      properties: {
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 7. Avatar UI Control Tools ===
  set_avatar_state: {
    name: 'set_avatar_state',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    avatarOnly: true,
    idempotent: true,
    description: 'Update the CEP panel avatar visual state and status message (UI-only, never touches AE project).',
    inputSchema: {
      type: 'object',
      required: ['state'],
      properties: {
        state: { type: 'string', enum: VALID_AVATAR_STATES },
        message: { type: 'string', maxLength: 300 },
        progress: { type: 'number', minimum: 0, maximum: 100 },
        durationMs: { type: 'number', minimum: 0, maximum: 60000 },
        priority: { type: 'number', minimum: 0, maximum: 100 }
      },
      additionalProperties: false
    }
  },
  get_avatar_state: {
    name: 'get_avatar_state',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    avatarOnly: true,
    idempotent: true,
    description: 'Get the current state, visible DOM state, active pack, and settings of the CEP panel avatar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  set_avatar_message: {
    name: 'set_avatar_message',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    avatarOnly: true,
    idempotent: true,
    description: 'Display a status message from the avatar (UI-only).',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string', minLength: 1, maxLength: 300 },
        durationMs: { type: 'number', minimum: 0, maximum: 60000 }
      },
      additionalProperties: false
    }
  },
  play_avatar_reaction: {
    name: 'play_avatar_reaction',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    avatarOnly: true,
    idempotent: false,
    description: 'Play a temporary emotional reaction animation on the avatar (UI-only).',
    inputSchema: {
      type: 'object',
      required: ['reaction'],
      properties: {
        reaction: { type: 'string', enum: VALID_AVATAR_REACTIONS },
        message: { type: 'string', maxLength: 300 },
        durationMs: { type: 'number', minimum: 300, maximum: 15000 }
      },
      additionalProperties: false
    }
  },
  set_avatar_pack: {
    name: 'set_avatar_pack',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    avatarOnly: true,
    idempotent: true,
    description: 'Switch the active Avatar Pack by ID inside the CEP panel.',
    inputSchema: {
      type: 'object',
      required: ['packId'],
      properties: {
        packId: { type: 'string', minLength: 1, maxLength: 100 }
      },
      additionalProperties: false
    }
  },

  // === 8. Desktop Companion — Visible Computer Use (Observe) ===
  list_windows: {
    name: 'list_windows',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'List visible desktop windows filtered to approved applications.',
    inputSchema: {
      type: 'object',
      properties: {
        appName: { type: 'string', maxLength: 120 },
        includeUnapprovedNamesOnly: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  get_active_window: {
    name: 'get_active_window',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Get the currently focused desktop window metadata and whether it is allowlisted.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  get_window_bounds: {
    name: 'get_window_bounds',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Get bounding rectangle and monitor/DPI info for an approved window.',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string', maxLength: 120 },
        appName: { type: 'string', maxLength: 120 },
        titleContains: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  get_screen_info: {
    name: 'get_screen_info',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Get connected monitors, bounds, DPI/Retina scale factors, and virtual desktop extents.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  get_cursor_position: {
    name: 'get_cursor_position',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Get current OS cursor coordinates and active monitor.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  capture_screen: {
    name: 'capture_screen',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Capture a redacted screenshot of a monitor (redacting unapproved/sensitive regions by default).',
    inputSchema: {
      type: 'object',
      properties: {
        displayId: { type: 'string', maxLength: 80 },
        includeBase64: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  capture_window: {
    name: 'capture_window',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Capture a screenshot of a specific allowlisted application window.',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string', maxLength: 120 },
        appName: { type: 'string', maxLength: 120 },
        titleContains: { type: 'string', maxLength: 200 },
        includeBase64: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  capture_region: {
    name: 'capture_region',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Capture a cropped screen region (preferred minimum-data capture) inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['x', 'y', 'width', 'height'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        width: { type: 'number', minimum: 4, maximum: 16384 },
        height: { type: 'number', minimum: 4, maximum: 16384 },
        includeBase64: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  find_ui_element: {
    name: 'find_ui_element',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Locate UI elements via native Accessibility / UI Automation inside an approved application.',
    inputSchema: {
      type: 'object',
      properties: {
        appName: { type: 'string', maxLength: 120 },
        windowId: { type: 'string', maxLength: 120 },
        name: { type: 'string', maxLength: 200 },
        role: { type: 'string', maxLength: 80 },
        automationId: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  inspect_accessibility_tree: {
    name: 'inspect_accessibility_tree',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Inspect bounded Accessibility / UI Automation tree of an approved window.',
    inputSchema: {
      type: 'object',
      properties: {
        appName: { type: 'string', maxLength: 120 },
        windowId: { type: 'string', maxLength: 120 },
        maxDepth: { type: 'number', minimum: 1, maximum: 6 },
        maxNodes: { type: 'number', minimum: 1, maximum: 300 }
      },
      additionalProperties: false
    }
  },
  wait_for_window: {
    name: 'wait_for_window',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Wait until an approved window matching appName/titleContains appears.',
    inputSchema: {
      type: 'object',
      properties: {
        appName: { type: 'string', maxLength: 120 },
        titleContains: { type: 'string', maxLength: 200 },
        timeoutMs: { type: 'number', minimum: 100, maximum: 30000 }
      },
      additionalProperties: false
    }
  },
  wait_for_ui_element: {
    name: 'wait_for_ui_element',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Wait until a specific UI element becomes visible/enabled in an approved app.',
    inputSchema: {
      type: 'object',
      properties: {
        appName: { type: 'string', maxLength: 120 },
        name: { type: 'string', maxLength: 200 },
        role: { type: 'string', maxLength: 80 },
        timeoutMs: { type: 'number', minimum: 100, maximum: 30000 }
      },
      additionalProperties: false
    }
  },
  wait_for_screen_change: {
    name: 'wait_for_screen_change',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'Wait until a screen region hash changes (e.g. render/dialog completion).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        width: { type: 'number', minimum: 4, maximum: 16384 },
        height: { type: 'number', minimum: 4, maximum: 16384 },
        timeoutMs: { type: 'number', minimum: 100, maximum: 30000 }
      },
      additionalProperties: false
    }
  },

  // === 9. Desktop Companion — Visible Computer Use (Control) ===
  focus_window: {
    name: 'focus_window',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'Bring an allowlisted application window to the foreground.',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string', maxLength: 120 },
        appName: { type: 'string', maxLength: 120 },
        titleContains: { type: 'string', maxLength: 200 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  move_mouse: {
    name: 'move_mouse',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'Smoothly move the real system cursor + Muse companion to (x, y) inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        durationMs: { type: 'number', minimum: 50, maximum: 4000 },
        coordinateSpace: { type: 'string', enum: ['logical', 'screenshot'] },
        screenshotId: { type: 'string', maxLength: 80 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  hover: {
    name: 'hover',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'Move the real cursor over (x, y) and highlight the target with a warm Muse ring.',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        durationMs: { type: 'number', minimum: 50, maximum: 4000 },
        screenshotId: { type: 'string', maxLength: 80 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  click: {
    name: 'click',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Visibly move, highlight target with warm-orange ring, verify approved window, and click at (x, y).',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        button: { type: 'string', enum: ['left', 'middle', 'right'] },
        coordinateSpace: { type: 'string', enum: ['logical', 'screenshot'] },
        screenshotId: { type: 'string', maxLength: 80 },
        verifyChange: { type: 'boolean' },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  double_click: {
    name: 'double_click',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Visibly move, highlight target, and double-click at (x, y) inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        coordinateSpace: { type: 'string', enum: ['logical', 'screenshot'] },
        screenshotId: { type: 'string', maxLength: 80 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  right_click: {
    name: 'right_click',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Visibly move, highlight target, and right-click at (x, y) inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        coordinateSpace: { type: 'string', enum: ['logical', 'screenshot'] },
        screenshotId: { type: 'string', maxLength: 80 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  mouse_down: {
    name: 'mouse_down',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Press and hold a mouse button inside an approved window (auto-released on interruption or Emergency Stop).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        button: { type: 'string', enum: ['left', 'middle', 'right'] },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  mouse_up: {
    name: 'mouse_up',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'Release a mouse button.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        button: { type: 'string', enum: ['left', 'middle', 'right'] }
      },
      additionalProperties: false
    }
  },
  drag: {
    name: 'drag',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Visibly drag from (fromX, fromY) to (toX, toY) with a soft drag trail inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['fromX', 'fromY', 'toX', 'toY'],
      properties: {
        fromX: { type: 'number', minimum: -32768, maximum: 32768 },
        fromY: { type: 'number', minimum: -32768, maximum: 32768 },
        toX: { type: 'number', minimum: -32768, maximum: 32768 },
        toY: { type: 'number', minimum: -32768, maximum: 32768 },
        durationMs: { type: 'number', minimum: 100, maximum: 5000 },
        button: { type: 'string', enum: ['left', 'right'] },
        screenshotId: { type: 'string', maxLength: 80 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  scroll: {
    name: 'scroll',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: false,
    description: 'Scroll vertically/horizontally at optional coordinates inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['deltaY'],
      properties: {
        x: { type: 'number', minimum: -32768, maximum: 32768 },
        y: { type: 'number', minimum: -32768, maximum: 32768 },
        deltaX: { type: 'number', minimum: -5000, maximum: 5000 },
        deltaY: { type: 'number', minimum: -5000, maximum: 5000 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  type_text: {
    name: 'type_text',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Type visible text inside an approved non-password field.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 2000 },
        delayMs: { type: 'number', minimum: 0, maximum: 200 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  press_key: {
    name: 'press_key',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Press and release a single key inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['key'],
      properties: {
        key: { type: 'string', minLength: 1, maxLength: 40 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  hotkey: {
    name: 'hotkey',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Execute a keyboard shortcut (e.g. ["Control", "z"]) inside an approved window.',
    inputSchema: {
      type: 'object',
      required: ['keys'],
      properties: {
        keys: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 32 }, minItems: 1, maxItems: 5 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  key_down: {
    name: 'key_down',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: false,
    description: 'Hold a key down (auto-released on interruption or Emergency Stop).',
    inputSchema: {
      type: 'object',
      required: ['key'],
      properties: {
        key: { type: 'string', minLength: 1, maxLength: 40 }
      },
      additionalProperties: false
    }
  },
  key_up: {
    name: 'key_up',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'Release a held key.',
    inputSchema: {
      type: 'object',
      required: ['key'],
      properties: {
        key: { type: 'string', minLength: 1, maxLength: 40 }
      },
      additionalProperties: false
    }
  },
  read_clipboard: {
    name: 'read_clipboard',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: false,
    sensitive: true, // Always requires explicit user approval!
    idempotent: true,
    description: 'Read system clipboard text (strictly requires explicit user approval every time).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  write_clipboard: {
    name: 'write_clipboard',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    sensitive: true, // Always requires explicit user approval!
    idempotent: true,
    description: 'Write text to system clipboard (strictly requires explicit user approval every time).',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 5000 }
      },
      additionalProperties: false
    }
  },
  launch_app: {
    name: 'launch_app',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    consequentialInGuided: true,
    idempotent: true,
    description: 'Launch or focus an explicitly allowlisted application (e.g. Adobe After Effects).',
    inputSchema: {
      type: 'object',
      required: ['appName'],
      properties: {
        appName: { type: 'string', minLength: 1, maxLength: 120 },
        narrationFa: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  close_app: {
    name: 'close_app',
    category: 'computer',
    executor: 'computer',
    accessLevel: 'guided_computer_use',
    requiredScopes: ['computer:control'],
    mutating: true,
    sensitive: true, // Closing apps ALWAYS requires explicit approval!
    destructive: true,
    idempotent: false,
    description: 'Close an allowlisted application window (always requires explicit approval).',
    inputSchema: {
      type: 'object',
      required: ['appName'],
      properties: {
        appName: { type: 'string', minLength: 1, maxLength: 120 },
        windowId: { type: 'string', maxLength: 120 }
      },
      additionalProperties: false
    }
  },
  ...TOOL_EXTENSIONS
};

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateColorValue(val, key) {
  if (typeof val === 'string') {
    if (!/^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val.trim())) {
      return `Argument "${key}" must be a valid #RGB or #RRGGBB hex color.`;
    }
    return null;
  }
  if (Array.isArray(val) && (val.length === 3 || val.length === 4)) {
    for (const n of val) {
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 255) {
        return `Color array "${key}" values must be finite numbers in 0..1 or 0..255.`;
      }
    }
    return null;
  }
  return `Argument "${key}" must be a #RRGGBB hex string or [r, g, b] array.`;
}

function validateAudioLevelsValue(val, key) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < -192 || val > 24) {
      return `Argument "${key}" must be a finite dB value between -192 and +24.`;
    }
    return null;
  }
  if (Array.isArray(val) && val.length === 2) {
    for (const n of val) {
      if (typeof n !== 'number' || !Number.isFinite(n) || n < -192 || n > 24) {
        return `Argument "${key}" stereo array elements must be finite dB values between -192 and +24.`;
      }
    }
    return null;
  }
  return `Argument "${key}" must be a finite dB number or [leftDb, rightDb] pair.`;
}

function validateAePropertyValue(val, key) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? null : `Argument "${key}" must be finite.`;
  }
  if (typeof val === 'boolean') return null;
  if (typeof val === 'string') {
    return val.length <= 2000 ? null : `Argument "${key}" string too long.`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0 || val.length > 16) {
      return `Argument "${key}" array must contain 1..16 finite numbers.`;
    }
    for (const item of val) {
      if (typeof item !== 'number' || !Number.isFinite(item)) {
        return `Argument "${key}" array elements must be finite numbers.`;
      }
    }
    return null;
  }
  return `Argument "${key}" must be a finite number, boolean, string, or numeric array.`;
}

function validateEffectChain(val, key) {
  if (!Array.isArray(val) || val.length < 1 || val.length > 20) {
    return `Argument "${key}" must be an array of 1..20 effects.`;
  }
  for (let i = 0; i < val.length; i++) {
    const item = val[i];
    if (!isPlainObject(item)) {
      return `Element ${i} of "${key}" must be an object.`;
    }
    for (const k of Object.keys(item)) {
      if (k !== 'effectName' && k !== 'properties') {
        return `Unknown key "${k}" inside effects[${i}].`;
      }
    }
    if (typeof item.effectName !== 'string' || !item.effectName.trim() || item.effectName.length > 200) {
      return `effects[${i}].effectName must be a non-empty string (<=200 chars).`;
    }
    if (item.properties !== undefined) {
      if (!isPlainObject(item.properties)) {
        return `effects[${i}].properties must be an object.`;
      }
      const pKeys = Object.keys(item.properties);
      if (pKeys.length > 50) {
        return `effects[${i}].properties exceeds max 50 properties.`;
      }
      for (const pk of pKeys) {
        const err = validateAePropertyValue(item.properties[pk], `effects[${i}].properties.${pk}`);
        if (err) return err;
      }
    }
  }
  return null;
}

function validateAgainstSchema(args, schema) {
  if (!isPlainObject(args)) {
    return 'arguments must be a JSON object.';
  }
  const safetyErr = validateJsonSafety(args);
  if (safetyErr) return safetyErr;

  const props = schema.properties || {};
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!Object.prototype.hasOwnProperty.call(props, key)) {
        return `Unknown argument "${key}" is not allowed.`;
      }
    }
  }
  if (Array.isArray(schema.required)) {
    for (const reqKey of schema.required) {
      if (args[reqKey] === undefined || args[reqKey] === null) {
        return `Missing required argument "${reqKey}".`;
      }
    }
  }

  for (const [key, val] of Object.entries(args)) {
    if (val === undefined || val === null) continue;
    const def = props[key];
    if (!def) continue;

    if (def.type === 'color') {
      const err = validateColorValue(val, key);
      if (err) return err;
      continue;
    }
    if (def.type === 'audio_levels') {
      const err = validateAudioLevelsValue(val, key);
      if (err) return err;
      continue;
    }
    if (def.type === 'ae_value') {
      const err = validateAePropertyValue(val, key);
      if (err) return err;
      continue;
    }
    if (def.type === 'effect_chain') {
      const err = validateEffectChain(val, key);
      if (err) return err;
      continue;
    }
    if (def.type === 'leading_value') {
      if (val === 'auto') continue;
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 5000) {
        return `Argument "${key}" must be "auto" or a finite number in 0..5000.`;
      }
      continue;
    }

    if (def.type === 'string') {
      if (typeof val !== 'string') return `Argument "${key}" must be a string.`;
      if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(val)) {
        return `Argument "${key}" contains invalid control characters.`;
      }
      if (def.minLength !== undefined && val.length < def.minLength) {
        return `Argument "${key}" length must be >= ${def.minLength}.`;
      }
      if (def.maxLength !== undefined && val.length > def.maxLength) {
        return `Argument "${key}" length must be <= ${def.maxLength}.`;
      }
      if (def.enum && !def.enum.includes(val)) {
        return `Argument "${key}" must be one of: ${def.enum.join(', ')}.`;
      }
    } else if (def.type === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return `Argument "${key}" must be a finite number.`;
      }
      if (def.minimum !== undefined && val < def.minimum) {
        return `Argument "${key}" must be >= ${def.minimum}.`;
      }
      if (def.exclusiveMinimum !== undefined && val <= def.exclusiveMinimum) {
        return `Argument "${key}" must be > ${def.exclusiveMinimum}.`;
      }
      if (def.maximum !== undefined && val > def.maximum) {
        return `Argument "${key}" must be <= ${def.maximum}.`;
      }
    } else if (def.type === 'boolean') {
      if (typeof val !== 'boolean') {
        return `Argument "${key}" must be a boolean.`;
      }
    } else if (def.type === 'object') {
      if (!isPlainObject(val)) return `Argument "${key}" must be an object.`;
      if (def.properties) {
        const subErr = validateAgainstSchema(val, def);
        if (subErr) return subErr;
      }
    } else if (def.type === 'array') {
      if (!Array.isArray(val)) return `Argument "${key}" must be an array.`;
      if (def.minItems !== undefined && val.length < def.minItems) {
        return `Argument "${key}" must have at least ${def.minItems} items.`;
      }
      if (def.maxItems !== undefined && val.length > def.maxItems) {
        return `Argument "${key}" must have at most ${def.maxItems} items.`;
      }
      if (def.items) {
        for (const item of val) {
          if (def.items.type === 'number') {
            if (typeof item !== 'number' || !Number.isFinite(item)) {
              return `All elements of "${key}" must be finite numbers.`;
            }
            if (def.items.minimum !== undefined && item < def.items.minimum) {
              return `All elements of "${key}" must be >= ${def.items.minimum}.`;
            }
            if (def.items.maximum !== undefined && item > def.items.maximum) {
              return `All elements of "${key}" must be <= ${def.items.maximum}.`;
            }
          } else if (def.items.type === 'string') {
            if (typeof item !== 'string' || item.length < (def.items.minLength || 0) || item.length > (def.items.maxLength || 200)) {
              return `All elements of "${key}" must be valid strings.`;
            }
          } else if (def.items.type === 'object') {
            if (!isPlainObject(item)) {
              return `All elements of "${key}" must be objects.`;
            }
            if (def.items.properties) {
              const itemErr = validateAgainstSchema(item, def.items);
              if (itemErr) return itemErr;
            }
          }
        }
      }
    }
  }

  return null;
}

function validateExpressionSafety(expression) {
  const str = String(expression || '');
  for (const re of FORBIDDEN_EXPRESSION_PATTERNS) {
    if (re.test(str)) {
      return `Expression contains forbidden/unsafe construct matching ${re}. Use apply_expression_template or remove dangerous calls.`;
    }
  }
  return null;
}

function validateCommandRequest(body, config = {}) {
  if (!isPlainObject(body)) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'Request body must be a JSON object.' };
  }
  const topSafety = validateJsonSafety(body);
  if (topSafety) {
    return { ok: false, code: 'UNSAFE_PAYLOAD', message: topSafety };
  }

  if (body.script !== undefined || body.evalScript !== undefined || body.code !== undefined) {
    return {
      ok: false,
      code: 'ARBITRARY_SCRIPT_FORBIDDEN',
      message: 'Arbitrary ExtendScript or code execution is strictly forbidden. Use an allowlisted structured tool.'
    };
  }

  const toolName = typeof body.tool === 'string' ? body.tool.trim() : '';
  if (!toolName) {
    return { ok: false, code: 'INVALID_TOOL', message: 'Missing "tool" name.' };
  }

  if (!Object.prototype.hasOwnProperty.call(TOOL_CATALOG, toolName)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TOOL',
      message: `Tool "${toolName}" is not in the MuseMotion allowlist.`
    };
  }
  const toolDef = TOOL_CATALOG[toolName];

  let rawArgs = body.arguments;
  if (rawArgs === undefined || rawArgs === null || rawArgs === '') {
    rawArgs = {};
  } else if (typeof rawArgs === 'string' && rawArgs.trim().startsWith('{')) {
    try { rawArgs = JSON.parse(rawArgs); } catch (_e) {}
  }
  const args = rawArgs;
  const schemaErr = validateAgainstSchema(args, toolDef.inputSchema);
  if (schemaErr) {
    return { ok: false, code: 'VALIDATION_ERROR', message: schemaErr };
  }

  // Cross-field checks
  if (args.scope === 'layers_matching_name' && !args.namePattern) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'namePattern is required when scope is "layers_matching_name".' };
  }
  if (toolName === 'set_keyframe_value' && args.keyIndex === undefined && args.time === undefined) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'set_keyframe_value requires either "keyIndex" or "time".' };
  }
  if (toolName === 'set_leading' && args.leading === undefined && args.autoLeading === undefined) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'set_leading requires "leading" or "autoLeading".' };
  }
  if (toolName === 'add_audio_layer' && args.assetId === undefined && !args.assetName) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'add_audio_layer requires either "assetId" or "assetName".' };
  }
  if ((toolName === 'add_audio_layer' || toolName === 'duplicate_layer_at_time' || toolName === 'set_layer_timing') &&
      args.inPoint !== undefined && args.outPoint !== undefined && args.outPoint <= args.inPoint) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'outPoint must be strictly greater than inPoint.' };
  }
  if (toolName === 'add_expression') {
    const exprErr = validateExpressionSafety(args.expression);
    if (exprErr) {
      return { ok: false, code: 'UNSAFE_EXPRESSION', message: exprErr };
    }
  }
  if (toolName === 'reorder_layer' && !args.position && args.beforeIndex === undefined && args.afterIndex === undefined) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'reorder_layer requires position, beforeIndex, or afterIndex.' };
  }

  // Path sandboxing checks (when local allowedPaths configured or on local executors)
  const normalizedArgs = { ...args };
  const enforcePaths = config.skipPathCheck !== true;
  if (enforcePaths) {
    const allowedRoots = Array.isArray(config.allowedPaths) ? config.allowedPaths : [];
    if (toolName === 'save_project' && normalizedArgs.path) {
      const pathCheck = validateSafePath(normalizedArgs.path, allowedRoots, { rejectSymlink: true });
      if (!pathCheck.ok) {
        return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
      }
      normalizedArgs.path = pathCheck.resolvedPath;
    }
    if (toolName === 'save_project_copy' && normalizedArgs.directory) {
      const pathCheck = validateSafePath(normalizedArgs.directory, allowedRoots, { rejectSymlink: true });
      if (!pathCheck.ok) {
        return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
      }
      normalizedArgs.directory = pathCheck.resolvedPath;
    }
    if (toolName === 'set_render_output') {
      const pathCheck = validateSafePath(normalizedArgs.outputPath, allowedRoots, { rejectSymlink: true });
      if (!pathCheck.ok) {
        return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
      }
      normalizedArgs.outputPath = pathCheck.resolvedPath;
    }
    for (const pathKey of ['outputPath', 'outputDir', 'searchDir', 'filePath', 'presetPath']) {
      if (normalizedArgs[pathKey] && typeof normalizedArgs[pathKey] === 'string') {
        const pathCheck = validateSafePath(normalizedArgs[pathKey], allowedRoots, { rejectSymlink: true });
        if (!pathCheck.ok) {
          return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
        }
        normalizedArgs[pathKey] = pathCheck.resolvedPath;
      }
    }
  }

  const isSensitive = typeof toolDef.sensitive === 'function'
    ? Boolean(toolDef.sensitive(normalizedArgs))
    : Boolean(toolDef.sensitive || toolDef.requiresApproval);

  const curAccessMode = normalizeAccessMode(config.currentAccessMode || config.accessLevel || 'api_edit') || 'api_edit';
  const needsGuidedApproval = Boolean(toolDef.consequentialInGuided) && curAccessMode === 'guided_computer_use';

  const requiresApproval = normalizedArgs.dryRun === true
    ? false
    : Boolean(body.requiresApproval) || isSensitive || needsGuidedApproval;

  return {
    ok: true,
    toolDef,
    arguments: normalizedArgs,
    requiresApproval,
    irreversible: Boolean(toolDef.irreversible),
    destructive: Boolean(toolDef.destructive)
  };
}

module.exports = {
  VALID_SCOPES,
  VALID_ALIGNMENTS,
  VALID_AVATAR_STATES,
  VALID_AVATAR_REACTIONS,
  SAFE_EXPRESSION_TEMPLATES,
  TOOL_CATALOG,
  validateCommandRequest,
  validateExpressionSafety
};
