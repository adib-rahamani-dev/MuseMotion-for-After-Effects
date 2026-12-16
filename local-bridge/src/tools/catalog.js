'use strict';

const { validateSafePath } = require('../security');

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
  'greeting',
  'listening',
  'thinking',
  'talking',
  'working',
  'loading',
  'approval',
  'happy',
  'excited',
  'surprised',
  'confused',
  'sleepy',
  'love',
  'grumpy',
  'sad',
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

const SCOPE_PROPERTIES = {
  scope: { type: 'string', enum: VALID_SCOPES, description: 'Target scope for the operation.' },
  compId: { type: 'number', description: 'Optional composition numeric ID.' },
  compName: { type: 'string', description: 'Optional composition name.' },
  namePattern: { type: 'string', description: 'Layer name pattern when scope is layers_matching_name.' },
  matchMode: { type: 'string', enum: ['contains', 'exact', 'startsWith'], description: 'Pattern match mode.' },
  includeAllComps: { type: 'boolean', description: 'Search all compositions when using name or text-only scope.' },
  dryRun: { type: 'boolean', description: 'Preview changes without mutating After Effects project.' }
};

const TARGET_LAYER_PROPERTIES = {
  compId: { type: 'number' },
  compName: { type: 'string' },
  layerIndex: { type: 'number' },
  layerName: { type: 'string' },
  dryRun: { type: 'boolean' }
};

const TOOL_CATALOG = {
  // === 1. Read Tools ===
  get_project_info: {
    name: 'get_project_info',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Read metadata about the currently open After Effects project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  list_compositions: {
    name: 'list_compositions',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'List all compositions in the After Effects project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  get_composition_info: {
    name: 'get_composition_info',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Get detailed properties of the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  list_layers: {
    name: 'list_layers',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'List layers matching a scope (default: active_composition).',
    inputSchema: {
      type: 'object',
      properties: { ...SCOPE_PROPERTIES },
      additionalProperties: false
    }
  },
  get_layer_info: {
    name: 'get_layer_info',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Inspect transform, effects, masks, and text summary for a specific layer.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        layerIndex: { type: 'number' },
        layerName: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  list_text_layers: {
    name: 'list_text_layers',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'List all text layers and their typography properties across a scope.',
    inputSchema: {
      type: 'object',
      properties: { ...SCOPE_PROPERTIES },
      additionalProperties: false
    }
  },
  list_fonts_used: {
    name: 'list_fonts_used',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'List unique PostScript font names used in text layers across a scope.',
    inputSchema: {
      type: 'object',
      properties: { ...SCOPE_PROPERTIES },
      additionalProperties: false
    }
  },
  get_selected_layers: {
    name: 'get_selected_layers',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Return currently selected layers in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  get_current_time: {
    name: 'get_current_time',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Get the current playhead time, frame number, and timecode.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  capture_current_frame: {
    name: 'capture_current_frame',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
    description: 'Render the active composition at current (or given) time to a temporary PNG image.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        time: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },

  // === 2. Text & Font Tools ===
  set_font: {
    name: 'set_font',
    category: 'text',
    accessLevel: 'safe_edit',
    mutating: true,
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
    accessLevel: 'safe_edit',
    mutating: true,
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
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set fill color on target text layers (#RRGGBB or [r,g,b]).',
    inputSchema: {
      type: 'object',
      required: ['color'],
      properties: {
        ...SCOPE_PROPERTIES,
        color: { description: 'Hex #RRGGBB or RGB array [r, g, b].' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  replace_text: {
    name: 'replace_text',
    category: 'text',
    accessLevel: 'safe_edit',
    mutating: true,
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
    accessLevel: 'safe_edit',
    mutating: true,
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
    accessLevel: 'safe_edit',
    mutating: true,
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
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set line leading (numeric or autoLeading=true) on target text layers.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SCOPE_PROPERTIES,
        leading: { description: 'Numeric leading or "auto".' },
        autoLeading: { type: 'boolean' },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },

  // === 3. Layer Tools ===
  create_text_layer: {
    name: 'create_text_layer',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Create a new text layer in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        text: { type: 'string', maxLength: 10000 },
        name: { type: 'string', maxLength: 255 },
        font: { type: 'string', maxLength: 200 },
        fontSize: { type: 'number', exclusiveMinimum: 0, maximum: 5000 },
        color: {},
        position: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 },
        startTime: { type: 'number' },
        duration: { type: 'number', exclusiveMinimum: 0 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_solid_layer: {
    name: 'create_solid_layer',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Create a new solid layer in the active or specified composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        name: { type: 'string', maxLength: 255 },
        color: {},
        width: { type: 'number', minimum: 1, maximum: 30000 },
        height: { type: 'number', minimum: 1, maximum: 30000 },
        pixelAspect: { type: 'number', exclusiveMinimum: 0, maximum: 10 },
        duration: { type: 'number', exclusiveMinimum: 0 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_shape_layer: {
    name: 'create_shape_layer',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Create a new shape layer (rectangle, ellipse, or empty).',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        name: { type: 'string', maxLength: 255 },
        shape: { type: 'string', enum: ['rectangle', 'ellipse', 'empty'] },
        size: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        roundness: { type: 'number', minimum: 0 },
        fillColor: {},
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  duplicate_layer: {
    name: 'duplicate_layer',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Duplicate target or selected layer(s).',
    inputSchema: {
      type: 'object',
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        newName: { type: 'string', maxLength: 255 }
      },
      additionalProperties: false
    }
  },
  rename_layer: {
    name: 'rename_layer',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Rename target or scoped layer(s).',
    inputSchema: {
      type: 'object',
      required: ['newName'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        newName: { type: 'string', minLength: 1, maxLength: 255 }
      },
      additionalProperties: false
    }
  },
  set_layer_position: {
    name: 'set_layer_position',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set Position [x, y] or [x, y, z] on target layers.',
    inputSchema: {
      type: 'object',
      required: ['position'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        position: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_scale: {
    name: 'set_layer_scale',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set Scale [sx, sy] or [sx, sy, sz] percentage on target layers.',
    inputSchema: {
      type: 'object',
      required: ['scale'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        scale: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_rotation: {
    name: 'set_layer_rotation',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set Z Rotation in degrees on target layers.',
    inputSchema: {
      type: 'object',
      required: ['rotation'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        rotation: { type: 'number', minimum: -360000, maximum: 360000 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_opacity: {
    name: 'set_layer_opacity',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set Opacity (0..100) on target layers.',
    inputSchema: {
      type: 'object',
      required: ['opacity'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        opacity: { type: 'number', minimum: 0, maximum: 100 },
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  set_layer_visibility: {
    name: 'set_layer_visibility',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Enable or disable visibility (eye switch) on target layers.',
    inputSchema: {
      type: 'object',
      required: ['visible'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        visible: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  precompose_layers: {
    name: 'precompose_layers',
    category: 'layer',
    accessLevel: 'safe_edit',
    mutating: true,
    sensitive: true,
    description: 'Pre-compose selected or specified layer indices into a nested composition.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        layerIndices: { type: 'array', items: { type: 'number', minimum: 1 } },
        name: { type: 'string', minLength: 1, maxLength: 255 },
        moveAllAttributes: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 4. Effects & Animation Tools ===
  add_effect: {
    name: 'add_effect',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Add an effect by matchName or display name to target layers.',
    inputSchema: {
      type: 'object',
      required: ['effectName'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        effectName: { type: 'string', minLength: 1, maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  set_effect_property: {
    name: 'set_effect_property',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set a property value inside an effect on a layer.',
    inputSchema: {
      type: 'object',
      required: ['effectName', 'propertyName', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        propertyName: { type: 'string', minLength: 1, maxLength: 200 },
        value: {},
        atTime: { type: 'number', minimum: 0 }
      },
      additionalProperties: false
    }
  },
  add_expression: {
    name: 'add_expression',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Set an After Effects expression on a property path (e.g. Transform.Position).',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'expression'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        expression: { type: 'string', maxLength: 10000 }
      },
      additionalProperties: false
    }
  },
  remove_expression: {
    name: 'remove_expression',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    sensitive: true,
    description: 'Remove an existing expression from a property path on target layers.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  add_keyframe: {
    name: 'add_keyframe',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Add a keyframe at a given time (or current comp time) on a layer property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        time: { type: 'number', minimum: 0 },
        value: {}
      },
      additionalProperties: false
    }
  },
  set_keyframe_value: {
    name: 'set_keyframe_value',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Update the value of an existing keyframe by index or nearest time.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'value'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        keyIndex: { type: 'number', minimum: 1 },
        time: { type: 'number', minimum: 0 },
        value: {}
      },
      additionalProperties: false
    }
  },
  apply_easy_ease: {
    name: 'apply_easy_ease',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Apply Bezier Easy Ease temporal easing to keyframes on a property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        ...TARGET_LAYER_PROPERTIES,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        keyIndices: { type: 'array', items: { type: 'number', minimum: 1 } },
        influence: { type: 'number', minimum: 0.1, maximum: 100 }
      },
      additionalProperties: false
    }
  },
  list_installed_effects: {
    name: 'list_installed_effects',
    category: 'read',
    accessLevel: 'read_only',
    mutating: false,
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
    accessLevel: 'read_only',
    mutating: false,
    description: 'Inspect all parameters of an effect on a layer or probe any installed 3rd-party plugin by matchName.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        effectName: { type: 'string', maxLength: 200 },
        probeEffectName: { type: 'string', maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  apply_effect_chain: {
    name: 'apply_effect_chain',
    category: 'effect',
    accessLevel: 'safe_edit',
    mutating: true,
    description: 'Apply multiple built-in or 3rd-party effects and their property values in a single Undo Group.',
    inputSchema: {
      type: 'object',
      required: ['effects'],
      properties: {
        ...SCOPE_PROPERTIES,
        layerIndex: { type: 'number' },
        layerName: { type: 'string' },
        effects: { type: 'array', minItems: 1, maxItems: 20 }
      },
      additionalProperties: false
    }
  },

  // === 5. Project & Render Tools ===
  save_project: {
    name: 'save_project',
    category: 'render',
    accessLevel: 'full_control',
    mutating: true,
    sensitive: true,
    description: 'Save the open After Effects project (requires approval and full_control).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', maxLength: 500 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  add_to_render_queue: {
    name: 'add_to_render_queue',
    category: 'render',
    accessLevel: 'full_control',
    mutating: true,
    sensitive: false,
    description: 'Add a composition to the After Effects Render Queue.',
    inputSchema: {
      type: 'object',
      properties: {
        compId: { type: 'number' },
        compName: { type: 'string' },
        renderSettingsTemplate: { type: 'string', maxLength: 200 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_render_output: {
    name: 'set_render_output',
    category: 'render',
    accessLevel: 'full_control',
    mutating: true,
    sensitive: true,
    description: 'Configure output file path and optional output module template on Render Queue item.',
    inputSchema: {
      type: 'object',
      required: ['outputPath'],
      properties: {
        renderQueueIndex: { type: 'number', minimum: 1 },
        outputModuleIndex: { type: 'number', minimum: 1 },
        outputPath: { type: 'string', minLength: 1, maxLength: 500 },
        outputModuleTemplate: { type: 'string', maxLength: 200 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  start_render: {
    name: 'start_render',
    category: 'render',
    accessLevel: 'full_control',
    mutating: true,
    sensitive: true,
    description: 'Start rendering queued items in Render Queue (blocking in After Effects ExtendScript).',
    inputSchema: {
      type: 'object',
      properties: {
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 6. Avatar UI Control Tools (Zero After Effects project access) ===
  set_avatar_state: {
    name: 'set_avatar_state',
    category: 'avatar',
    accessLevel: 'read_only',
    mutating: false,
    avatarOnly: true,
    description: 'Update the CEP panel avatar visual state and speech bubble (UI-only, never touches AE project).',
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
    accessLevel: 'read_only',
    mutating: false,
    avatarOnly: true,
    description: 'Get the current state, active pack, and settings of the CEP panel avatar.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  set_avatar_message: {
    name: 'set_avatar_message',
    category: 'avatar',
    accessLevel: 'read_only',
    mutating: false,
    avatarOnly: true,
    description: 'Display a speech bubble message from the avatar (UI-only).',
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
    accessLevel: 'read_only',
    mutating: false,
    avatarOnly: true,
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
    accessLevel: 'read_only',
    mutating: false,
    avatarOnly: true,
    description: 'Switch the active Avatar Pack by ID inside the CEP panel.',
    inputSchema: {
      type: 'object',
      required: ['packId'],
      properties: {
        packId: { type: 'string', minLength: 1, maxLength: 100 }
      },
      additionalProperties: false
    }
  }
};

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateAgainstSchema(args, schema) {
  if (!isPlainObject(args)) {
    return 'arguments must be a JSON object.';
  }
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
    } else if (def.type === 'array') {
      if (!Array.isArray(val)) return `Argument "${key}" must be an array.`;
      if (def.minItems !== undefined && val.length < def.minItems) {
        return `Argument "${key}" must have at least ${def.minItems} items.`;
      }
      if (def.maxItems !== undefined && val.length > def.maxItems) {
        return `Argument "${key}" must have at most ${def.maxItems} items.`;
      }
      if (def.items && def.items.type === 'number') {
        for (const item of val) {
          if (typeof item !== 'number' || !Number.isFinite(item)) {
            return `All elements of "${key}" must be finite numbers.`;
          }
          if (def.items.minimum !== undefined && item < def.items.minimum) {
            return `All elements of "${key}" must be >= ${def.items.minimum}.`;
          }
        }
      }
    }
  }

  return null;
}

function validateCommandRequest(body, config) {
  if (!isPlainObject(body)) {
    return { ok: false, code: 'INVALID_REQUEST', message: 'Request body must be a JSON object.' };
  }

  if (body.script !== undefined || body.evalScript !== undefined || body.code !== undefined) {
    return {
      ok: false,
      code: 'ARBITRARY_SCRIPT_FORBIDDEN',
      message: 'Arbitrary ExtendScript execution is strictly forbidden in v1. Use an allowlisted tool.'
    };
  }

  const toolName = typeof body.tool === 'string' ? body.tool.trim() : '';
  if (!toolName) {
    return { ok: false, code: 'INVALID_TOOL', message: 'Missing "tool" name.' };
  }

  const toolDef = TOOL_CATALOG[toolName];
  if (!toolDef) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TOOL',
      message: `Tool "${toolName}" is not in the MuseMotion v1 allowlist.`
    };
  }

  const args = body.arguments === undefined ? {} : body.arguments;
  const schemaErr = validateAgainstSchema(args, toolDef.inputSchema);
  if (schemaErr) {
    return { ok: false, code: 'VALIDATION_ERROR', message: schemaErr };
  }

  // Scope-specific cross-field checks
  if (args.scope === 'layers_matching_name' && !args.namePattern) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'namePattern is required when scope is "layers_matching_name".'
    };
  }

  if (toolName === 'set_keyframe_value' && args.keyIndex === undefined && args.time === undefined) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'set_keyframe_value requires either "keyIndex" or "time".'
    };
  }

  if (toolName === 'set_leading' && args.leading === undefined && args.autoLeading === undefined) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'set_leading requires "leading" or "autoLeading".'
    };
  }

  // Path sandboxing checks for file-writing tools
  const normalizedArgs = { ...args };
  if (toolName === 'save_project' && normalizedArgs.path) {
    const pathCheck = validateSafePath(normalizedArgs.path, config.allowedPaths);
    if (!pathCheck.ok) {
      return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
    }
    normalizedArgs.path = pathCheck.resolvedPath;
  }

  if (toolName === 'set_render_output') {
    const pathCheck = validateSafePath(normalizedArgs.outputPath, config.allowedPaths);
    if (!pathCheck.ok) {
      return { ok: false, code: 'PATH_NOT_ALLOWED', message: pathCheck.reason };
    }
    normalizedArgs.outputPath = pathCheck.resolvedPath;
  }

  const isSensitive = typeof toolDef.sensitive === 'function'
    ? Boolean(toolDef.sensitive(normalizedArgs))
    : Boolean(toolDef.sensitive);

  const requiresApproval = normalizedArgs.dryRun === true
    ? false
    : Boolean(body.requiresApproval) || isSensitive;

  return {
    ok: true,
    toolDef,
    arguments: normalizedArgs,
    requiresApproval
  };
}

module.exports = {
  VALID_SCOPES,
  VALID_AVATAR_STATES,
  VALID_AVATAR_REACTIONS,
  TOOL_CATALOG,
  validateCommandRequest
};
