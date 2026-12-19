'use strict';

/**
 * MuseMotion Extended Tool Definitions (Groups 1-12)
 * Merged into TOOL_CATALOG in shared/tool-catalog.js as the single source of truth.
 */

const BASE_LAYER_TARGET = {
  compId: { type: 'number', minimum: 1, maximum: 1000000000, description: 'Composition numeric ID.' },
  compName: { type: 'string', minLength: 1, maxLength: 300, description: 'Composition name.' },
  layerIndex: { type: 'number', minimum: 1, maximum: 50000, description: '1-based layer index.' },
  layerName: { type: 'string', minLength: 1, maxLength: 300, description: 'Layer name.' },
  dryRun: { type: 'boolean', description: 'Preview changes without mutating the project.' }
};

const COMP_TARGET = {
  compId: { type: 'number', minimum: 1, maximum: 1000000000, description: 'Composition numeric ID.' },
  compName: { type: 'string', minLength: 1, maxLength: 300, description: 'Composition name.' }
};

const TOOL_EXTENSIONS = {
  // === 1. Project & Compositions ===
  create_composition: {
    name: 'create_composition',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد کامپوزیشن جدید در پروژه افترافکت. Create a new composition with width, height, pixelAspect, duration, frameRate, and optional backgroundColor.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 200, description: 'Composition name.' },
        width: { type: 'number', minimum: 4, maximum: 16384, description: 'Width in pixels (default 1920).' },
        height: { type: 'number', minimum: 4, maximum: 16384, description: 'Height in pixels (default 1080).' },
        pixelAspect: { type: 'number', minimum: 0.1, maximum: 10, description: 'Pixel aspect ratio (default 1).' },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400, description: 'Duration in seconds (default 10).' },
        frameRate: { type: 'number', minimum: 1, maximum: 240, description: 'Frame rate fps (default 30).' },
        backgroundColor: { type: 'color', description: 'Optional [r,g,b] (0..1 or 0..255) or #RRGGBB.' },
        openInViewer: { type: 'boolean', description: 'Open the new composition in viewer (default true).' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  duplicate_composition: {
    name: 'duplicate_composition',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'تکثیر یک کامپوزیشن موجود همراه با لایه‌ها و کی‌فریم‌ها. Duplicate an existing composition safely.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        newName: { type: 'string', minLength: 1, maxLength: 200, description: 'Optional name for the duplicated composition.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_composition_settings: {
    name: 'set_composition_settings',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تغییر تنظیمات کامپوزیشن (ابعاد، فریم‌ریت، مدت‌زمان، رنگ پس‌زمینه). Update composition width, height, frameRate, duration, or backgroundColor.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        name: { type: 'string', minLength: 1, maxLength: 200 },
        width: { type: 'number', minimum: 4, maximum: 16384 },
        height: { type: 'number', minimum: 4, maximum: 16384 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        frameRate: { type: 'number', minimum: 1, maximum: 240 },
        backgroundColor: { type: 'color' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  import_asset: {
    name: 'import_asset',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['audio:edit', 'layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایمپورت فایل ویدیو، تصویر، صدا یا پروژه از مسیرهای مجاز سیستم به پروژه افترافکت. Import media file into the project (restricted to allowedPaths).',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: {
        filePath: { type: 'string', minLength: 1, maxLength: 600, description: 'Absolute path inside allowedPaths.' },
        importAs: { type: 'string', enum: ['footage', 'comp', 'comp_cropped'], description: 'Import mode (default footage).' },
        targetFolderName: { type: 'string', minLength: 1, maxLength: 200, description: 'Optional project bin folder.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  relink_missing_footage: {
    name: 'relink_missing_footage',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'اتصال مجدد فایل‌های گمشده (Missing Footage) از یک پوشه مجاز. Relink missing footage items by scanning a directory.',
    inputSchema: {
      type: 'object',
      required: ['searchDir'],
      properties: {
        searchDir: { type: 'string', minLength: 1, maxLength: 600, description: 'Directory inside allowedPaths to search for missing filenames.' },
        itemId: { type: 'number', minimum: 1, maximum: 1000000000, description: 'Optional specific footage item ID.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  collect_files: {
    name: 'collect_files',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['project:save'],
    mutating: true,
    idempotent: false,
    requiresApproval: true,
    description: 'جمع‌آوری فایل‌های پروژه و ذخیره کپی کامل در پوشه مقصد (نیازمند تأیید کاربر). Collect project and media files into an output folder.',
    inputSchema: {
      type: 'object',
      required: ['outputDir'],
      properties: {
        outputDir: { type: 'string', minLength: 1, maxLength: 600, description: 'Destination folder inside allowedPaths.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 2. Layers ===
  create_adjustment_layer: {
    name: 'create_adjustment_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد Adjustment Layer در کامپوزیشن برای اعمال افکت روی لایه‌های زیرین. Create an Adjustment Layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        name: { type: 'string', minLength: 1, maxLength: 200 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_null_layer: {
    name: 'create_null_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد Null Object برای کنترل گروهی یا دوربین و زوم. Create a Null layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        name: { type: 'string', minLength: 1, maxLength: 200 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
        threeD: { type: 'boolean', description: 'Enable 3D layer flag.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_camera_layer: {
    name: 'create_camera_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد دوربین سه‌بعدی در کامپوزیشن. Create a 3D Camera layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        name: { type: 'string', minLength: 1, maxLength: 200 },
        twoNode: { type: 'boolean', description: 'Create two-node camera with Point of Interest (default true).' },
        focalLength: { type: 'number', minimum: 5, maximum: 500, description: 'Focal length in mm (default 50).' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  create_light_layer: {
    name: 'create_light_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد لایه نور سه‌بعدی (Spot/Point/Parallel/Ambient). Create a 3D Light layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        name: { type: 'string', minLength: 1, maxLength: 200 },
        lightType: { type: 'string', enum: ['point', 'spot', 'parallel', 'ambient'], description: 'Light type (default point).' },
        color: { type: 'color' },
        intensity: { type: 'number', minimum: 0, maximum: 1000 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_layer_parent: {
    name: 'set_layer_parent',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم یا حذف Parent لایه برای اتصال حرکت لایه‌ها به هم. Set or clear a layer parent.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        parentLayerIndex: { type: 'number', minimum: 0, maximum: 50000, description: 'Parent layer index (0 clears parent).' },
        parentLayerName: { type: 'string', minLength: 1, maxLength: 300, description: 'Parent layer name.' },
        withJump: { type: 'boolean', description: 'Use setParentWithJump to preserve world transform (default true).' }
      },
      additionalProperties: false
    }
  },
  set_blend_mode: {
    name: 'set_blend_mode',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تغییر Blending Mode لایه (مثل Normal، Multiply، Screen، Overlay، Add). Set layer blending mode.',
    inputSchema: {
      type: 'object',
      required: ['blendMode'],
      properties: {
        ...BASE_LAYER_TARGET,
        blendMode: {
          type: 'string',
          enum: ['normal', 'multiply', 'screen', 'overlay', 'add', 'darken', 'lighten', 'soft_light', 'hard_light', 'difference', 'exclusion', 'color_dodge', 'color_burn'],
          description: 'Blending mode name.'
        }
      },
      additionalProperties: false
    }
  },
  set_track_matte: {
    name: 'set_track_matte',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم Track Matte لایه (Alpha/Luma/Inverted/None). Set layer track matte mode.',
    inputSchema: {
      type: 'object',
      required: ['trackMatte'],
      properties: {
        ...BASE_LAYER_TARGET,
        trackMatte: {
          type: 'string',
          enum: ['none', 'alpha', 'alpha_inverted', 'luma', 'luma_inverted']
        },
        matteLayerIndex: { type: 'number', minimum: 1, maximum: 50000, description: 'Optional matte source layer index (AE 2023+).' }
      },
      additionalProperties: false
    }
  },
  split_layer: {
    name: 'split_layer',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'برش لایه در زمان مشخص به دو بخش جداگانه. Split a layer at a given timestamp into two layers.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        time: { type: 'number', minimum: 0, maximum: 86400, description: 'Split time in seconds (defaults to comp current time).' }
      },
      additionalProperties: false
    }
  },
  set_layer_quality: {
    name: 'set_layer_quality',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم کیفیت رندر لایه (Best / Draft / Wireframe) و موشن‌بلور/سه‌بعدی. Set layer quality, motionBlur, or threeDLayer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        quality: { type: 'string', enum: ['best', 'draft', 'wireframe'] },
        motionBlur: { type: 'boolean' },
        threeDLayer: { type: 'boolean' },
        collapseTransformation: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 3. Transform & Animation ===
  set_layer_anchor: {
    name: 'set_layer_anchor',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم Anchor Point لایه (یا مرکزچینی خودکار انکرپوینت). Set layer Anchor Point [x, y] or center it on content.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        anchor: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3, description: 'Anchor Point [x, y] or [x, y, z].' },
        centerAnchor: { type: 'boolean', description: 'Center anchor point on layer sourceRectAtTime without moving visual position.' },
        time: { type: 'number', minimum: 0, maximum: 86400 }
      },
      additionalProperties: false
    }
  },
  delete_keyframe: {
    name: 'delete_keyframe',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'حذف کی‌فریم مشخص از یک ویژگی لایه. Delete keyframe(s) by index or time from a property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        ...BASE_LAYER_TARGET,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        keyIndex: { type: 'number', minimum: 1, maximum: 100000 },
        time: { type: 'number', minimum: 0, maximum: 86400 }
      },
      additionalProperties: false
    }
  },
  list_keyframes: {
    name: 'list_keyframes',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'فهرست همه کی‌فریم‌های یک ویژگی (زمان، مقدار، نوع درون‌یابی). List keyframes on a layer property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        compId: { type: 'number', minimum: 1, maximum: 1000000000 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  set_keyframe_interpolation: {
    name: 'set_keyframe_interpolation',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم نوع درون‌یابی و سرعت/تأثیر کی‌فریم (Bezier، Hold، Linear) روی هر ویژگی از جمله Position. Set keyframe interpolation (bezier/hold/linear) with influence & speed.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath', 'inType'],
      properties: {
        ...BASE_LAYER_TARGET,
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 },
        inType: { type: 'string', enum: ['bezier', 'hold', 'linear'] },
        outType: { type: 'string', enum: ['bezier', 'hold', 'linear'] },
        keyIndices: { type: 'array', items: { type: 'number', minimum: 1, maximum: 100000 }, maxItems: 500 },
        inInfluence: { type: 'number', minimum: 0.1, maximum: 100 },
        outInfluence: { type: 'number', minimum: 0.1, maximum: 100 },
        inSpeed: { type: 'number', minimum: -100000, maximum: 100000 },
        outSpeed: { type: 'number', minimum: -100000, maximum: 100000 }
      },
      additionalProperties: false
    }
  },
  get_expression: {
    name: 'get_expression',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'خواندن کد Expression فعلی یک ویژگی لایه. Read expression string and enabled state of a property.',
    inputSchema: {
      type: 'object',
      required: ['propertyPath'],
      properties: {
        compId: { type: 'number', minimum: 1, maximum: 1000000000 },
        compName: { type: 'string', minLength: 1, maxLength: 300 },
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 },
        propertyPath: { type: 'string', minLength: 1, maxLength: 300 }
      },
      additionalProperties: false
    }
  },
  apply_animation_preset: {
    name: 'apply_animation_preset',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit', 'layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال انیمیشن آماده و پارامتریک (bounce، pop، slide، fade، typewriter، wiggle، zoom_in، zoom_out) با Easy Ease خودکار. Apply parameterized motion preset to a layer.',
    inputSchema: {
      type: 'object',
      required: ['preset'],
      properties: {
        ...BASE_LAYER_TARGET,
        preset: { type: 'string', enum: ['bounce', 'pop', 'slide', 'fade', 'typewriter', 'wiggle', 'zoom_in', 'zoom_out'] },
        startTime: { type: 'number', minimum: 0, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 60 },
        direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] },
        amount: { type: 'number', minimum: 0.1, maximum: 1000 },
        overshoot: { type: 'number', minimum: 0, maximum: 100 }
      },
      additionalProperties: false
    }
  },
  copy_animation_between_layers: {
    name: 'copy_animation_between_layers',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit', 'layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'کپی کی‌فریم‌ها و انیمیشن Transform/Effects از یک لایه به لایه دیگر. Copy keyframes from source layer to target layer.',
    inputSchema: {
      type: 'object',
      required: ['targetLayerIndex'],
      properties: {
        ...COMP_TARGET,
        sourceLayerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        sourceLayerName: { type: 'string', minLength: 1, maxLength: 300 },
        targetLayerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        properties: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, maxItems: 20 },
        timeOffset: { type: 'number', minimum: -86400, maximum: 86400 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 4. Text & Typography ===
  list_installed_fonts: {
    name: 'list_installed_fonts',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'فهرست فونت‌های نصب‌شده در سیستم و در دسترس افترافکت (با قابلیت جستجو). List installed fonts available to After Effects.',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', minLength: 1, maxLength: 100 },
        limit: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  set_text_animator: {
    name: 'set_text_animator',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit', 'effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'افزودن Text Animator با Range Selector برای انیمیشن حرف‌به‌حرف (Opacity/Position/Scale/Rotation). Add per-character Text Animator.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        animatorName: { type: 'string', minLength: 1, maxLength: 100 },
        opacity: { type: 'number', minimum: 0, maximum: 100 },
        positionOffset: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 },
        scaleOffset: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 },
        rotation: { type: 'number', minimum: -3600, maximum: 3600 },
        startTime: { type: 'number', minimum: 0, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 60 },
        basedOn: { type: 'string', enum: ['characters', 'words', 'lines'] }
      },
      additionalProperties: false
    }
  },
  animate_text_in: {
    name: 'animate_text_in',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit', 'effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'انیمیشن ورود حرفه‌ای لایه متنی با سبک‌های آماده. Animate text layer entrance (fade_up, pop, typewriter, slide_in, blur_in).',
    inputSchema: {
      type: 'object',
      required: ['style'],
      properties: {
        ...BASE_LAYER_TARGET,
        style: { type: 'string', enum: ['fade_up', 'pop', 'typewriter', 'slide_in', 'blur_in'] },
        startTime: { type: 'number', minimum: 0, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 30 }
      },
      additionalProperties: false
    }
  },
  animate_text_out: {
    name: 'animate_text_out',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit', 'effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'انیمیشن خروج حرفه‌ای لایه متنی. Animate text layer exit (fade_down, pop_out, slide_out, blur_out).',
    inputSchema: {
      type: 'object',
      required: ['style'],
      properties: {
        ...BASE_LAYER_TARGET,
        style: { type: 'string', enum: ['fade_down', 'pop_out', 'slide_out', 'blur_out'] },
        endTime: { type: 'number', minimum: 0, maximum: 86400 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 30 }
      },
      additionalProperties: false
    }
  },

  // === 5. Effects, Masks & Color ===
  remove_effect: {
    name: 'remove_effect',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'حذف افکت از لایه با نام یا ایندکس. Remove an effect from a layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        effectIndex: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  add_mask: {
    name: 'add_mask',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit', 'layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'افزودن ماسک مستطیلی، بیضی یا چندضلعی به لایه. Add a mask (rectangle, ellipse, or custom vertices) to a layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        shape: { type: 'string', enum: ['rectangle', 'ellipse', 'polygon'] },
        bounds: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: '[left, top, width, height]' },
        feather: { type: 'number', minimum: 0, maximum: 1000 },
        expansion: { type: 'number', minimum: -1000, maximum: 1000 },
        inverted: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_mask_path: {
    name: 'set_mask_path',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم مسیر یا مستطیل ماسک موجود. Set mask shape vertices or rectangle bounds.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        maskIndex: { type: 'number', minimum: 1, maximum: 200 },
        bounds: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
        closed: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  set_mask_feather: {
    name: 'set_mask_feather',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم نرمی لبه ماسک (Mask Feather). Set mask feather [x, y] or uniform px.',
    inputSchema: {
      type: 'object',
      required: ['feather'],
      properties: {
        ...BASE_LAYER_TARGET,
        maskIndex: { type: 'number', minimum: 1, maximum: 200 },
        feather: { type: 'number', minimum: 0, maximum: 2000 }
      },
      additionalProperties: false
    }
  },
  set_mask_expansion: {
    name: 'set_mask_expansion',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم گسترش یا جمع‌شدگی ماسک (Mask Expansion). Set mask expansion in pixels.',
    inputSchema: {
      type: 'object',
      required: ['expansion'],
      properties: {
        ...BASE_LAYER_TARGET,
        maskIndex: { type: 'number', minimum: 1, maximum: 200 },
        expansion: { type: 'number', minimum: -2000, maximum: 2000 }
      },
      additionalProperties: false
    }
  },
  apply_color_correction: {
    name: 'apply_color_correction',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال اصلاح رنگ (Levels, Curves, Hue/Saturation, Lumetri Color). Apply color correction effect with parameters.',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: {
        ...BASE_LAYER_TARGET,
        mode: { type: 'string', enum: ['levels', 'curves', 'hue_saturation', 'lumetri'] },
        exposure: { type: 'number', minimum: -10, maximum: 10 },
        contrast: { type: 'number', minimum: -100, maximum: 100 },
        saturation: { type: 'number', minimum: -100, maximum: 200 },
        hue: { type: 'number', minimum: -360, maximum: 360 },
        gamma: { type: 'number', minimum: 0.1, maximum: 10 }
      },
      additionalProperties: false
    }
  },
  apply_blur_sharpen: {
    name: 'apply_blur_sharpen',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال بلور یا شارپ (Gaussian Blur, Fast Box Blur, Directional Blur, Sharpen). Apply blur or sharpen effect.',
    inputSchema: {
      type: 'object',
      required: ['mode', 'amount'],
      properties: {
        ...BASE_LAYER_TARGET,
        mode: { type: 'string', enum: ['gaussian', 'fast_box', 'directional', 'sharpen'] },
        amount: { type: 'number', minimum: 0, maximum: 1000 },
        direction: { type: 'number', minimum: -360, maximum: 360 },
        repeatEdgePixels: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  apply_glow: {
    name: 'apply_glow',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال افکت درخشش (Glow). Apply Adobe Glow effect with threshold, radius, and intensity.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        threshold: { type: 'number', minimum: 0, maximum: 100 },
        radius: { type: 'number', minimum: 0, maximum: 1000 },
        intensity: { type: 'number', minimum: 0, maximum: 20 }
      },
      additionalProperties: false
    }
  },
  apply_drop_shadow: {
    name: 'apply_drop_shadow',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال سایه نرم (Drop Shadow). Apply Drop Shadow with opacity, direction, distance, softness, and color.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        opacity: { type: 'number', minimum: 0, maximum: 100 },
        direction: { type: 'number', minimum: -360, maximum: 360 },
        distance: { type: 'number', minimum: 0, maximum: 1000 },
        softness: { type: 'number', minimum: 0, maximum: 1000 },
        color: { type: 'color' }
      },
      additionalProperties: false
    }
  },
  apply_grain: {
    name: 'apply_grain',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'افزودن بافت فیلم یا نویز (Add Grain / Noise). Apply film grain or noise effect.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        amount: { type: 'number', minimum: 0, maximum: 100 },
        size: { type: 'number', minimum: 0.1, maximum: 10 }
      },
      additionalProperties: false
    }
  },
  apply_vignette: {
    name: 'apply_vignette',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد وینیت سینمایی دور کادر (Vignette). Apply vignette using CC Vignette or Lumetri/Ramp.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        amount: { type: 'number', minimum: 0, maximum: 100 }
      },
      additionalProperties: false
    }
  },
  apply_chroma_key: {
    name: 'apply_chroma_key',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'حذف پرده سبز یا آبی (Keylight / Color Key). Apply chroma key effect.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        screenColor: { type: 'color' },
        tolerance: { type: 'number', minimum: 0, maximum: 255 }
      },
      additionalProperties: false
    }
  },

  // === 6. Audio & Sound Design ===
  list_audio_layers: {
    name: 'list_audio_layers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'فهرست لایه‌های صوتی کامپوزیشن همراه با زمان ورود/خروج و سطح صدا. List all audio-enabled layers in a composition.',
    inputSchema: {
      type: 'object',
      properties: { ...COMP_TARGET },
      additionalProperties: false
    }
  },
  detect_audio_peaks_and_beats: {
    name: 'detect_audio_peaks_and_beats',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'تحلیل ضرب‌آهنگ و قله‌های صوتی برای همگام‌سازی زوم و افکت صوتی. Analyze audio keyframes/markers or WAV peaks and return beat timestamps.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        thresholdDb: { type: 'number', minimum: -96, maximum: 12 },
        minGapSeconds: { type: 'number', minimum: 0.05, maximum: 30 },
        maxResults: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  add_markers_from_beats: {
    name: 'add_markers_from_beats',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'ایجاد مارکر روی تایم‌لاین بر اساس زمان‌بندی ضرب‌آهنگ‌ها. Add composition markers at detected or provided beat timestamps.',
    inputSchema: {
      type: 'object',
      required: ['timestamps'],
      properties: {
        ...COMP_TARGET,
        timestamps: { type: 'array', items: { type: 'number', minimum: 0, maximum: 86400 }, minItems: 1, maxItems: 500 },
        prefix: { type: 'string', minLength: 1, maxLength: 50 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  place_sfx_at_times: {
    name: 'place_sfx_at_times',
    category: 'audio',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['audio:edit', 'layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'قراردادن افکت صوتی در چند زمان مشخص با تنظیم گین (dB) و Fade برای هر کلیپ. Place an audio asset at multiple timestamps with gain and fade.',
    inputSchema: {
      type: 'object',
      required: ['placements'],
      properties: {
        ...COMP_TARGET,
        assetId: { type: 'number', minimum: 1, maximum: 1000000000 },
        assetName: { type: 'string', minLength: 1, maxLength: 300 },
        filePath: { type: 'string', minLength: 1, maxLength: 600 },
        placements: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: {
            type: 'object',
            required: ['time'],
            properties: {
              time: { type: 'number', minimum: 0, maximum: 86400 },
              gainDb: { type: 'number', minimum: -96, maximum: 24 },
              fadeInSec: { type: 'number', minimum: 0, maximum: 30 },
              fadeOutSec: { type: 'number', minimum: 0, maximum: 30 },
              name: { type: 'string', minLength: 1, maxLength: 200 }
            }
          }
        },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 7. Vision — THE AGENT MUST SEE ===
  capture_frame: {
    name: 'capture_frame',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'گرفتن تصویر واقعی از فریم کامپوزیشن و برگرداندن آن به‌صورت تصویر قابل مشاهده برای هوش مصنوعی. Capture frame at timestamp and return image to agent.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        time: { type: 'number', minimum: 0, maximum: 86400 },
        maxWidth: { type: 'number', minimum: 160, maximum: 3840 }
      },
      additionalProperties: false
    }
  },
  capture_frames: {
    name: 'capture_frames',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'گرفتن چند فریم هم‌زمان در زمان‌های مشخص برای دیدن جریان ویدیو توسط هوش مصنوعی. Capture multiple frames at timestamps and return images.',
    inputSchema: {
      type: 'object',
      required: ['timestamps'],
      properties: {
        ...COMP_TARGET,
        timestamps: { type: 'array', items: { type: 'number', minimum: 0, maximum: 86400 }, minItems: 1, maxItems: 12 },
        maxWidth: { type: 'number', minimum: 160, maximum: 1920 }
      },
      additionalProperties: false
    }
  },
  get_waveform_or_audio_summary: {
    name: 'get_waveform_or_audio_summary',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'خلاصه انرژی صوتی و سطوح صدا در طول تایم‌لاین. Return audio amplitude summary / levels over time.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        samples: { type: 'number', minimum: 4, maximum: 200 }
      },
      additionalProperties: false
    }
  },
  analyze_scene_cuts: {
    name: 'analyze_scene_cuts',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'تشخیص نقاط کات صحنه از روی مرز لایه‌ها، برش‌ها و تغییرات تایم‌لاین. Detect scene cut timestamps from layer in/out boundaries and markers.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        minGapSeconds: { type: 'number', minimum: 0.05, maximum: 30 }
      },
      additionalProperties: false
    }
  },
  get_layer_thumbnail: {
    name: 'get_layer_thumbnail',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'گرفتن تصویر بندانگشتی یک لایه خاص به‌صورت ایزوله (Solo موقت و بازگشت خودکار). Capture isolated thumbnail image of a single layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        time: { type: 'number', minimum: 0, maximum: 86400 },
        maxWidth: { type: 'number', minimum: 120, maximum: 1280 }
      },
      additionalProperties: false
    }
  },

  // === 8. Markers, Guides & Organization ===
  delete_marker: {
    name: 'delete_marker',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'حذف مارکر از کامپوزیشن یا لایه. Delete a marker by index or time.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        markerIndex: { type: 'number', minimum: 1, maximum: 10000 },
        time: { type: 'number', minimum: 0, maximum: 86400 }
      },
      additionalProperties: false
    }
  },
  add_guide: {
    name: 'add_guide',
    category: 'timeline',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'افزودن خط راهنما (Guide) افقی یا عمودی به کامپوزیشن. Add a horizontal or vertical guide to a composition.',
    inputSchema: {
      type: 'object',
      required: ['orientation', 'position'],
      properties: {
        ...COMP_TARGET,
        orientation: { type: 'string', enum: ['horizontal', 'vertical'] },
        position: { type: 'number', minimum: -10000, maximum: 20000 }
      },
      additionalProperties: false
    }
  },
  label_layers: {
    name: 'label_layers',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تغییر رنگ لیبل لایه‌ها در تایم‌لاین (۰ تا ۱۶). Set After Effects label color index (0-16) on matching layers.',
    inputSchema: {
      type: 'object',
      required: ['label'],
      properties: {
        ...COMP_TARGET,
        label: { type: 'number', minimum: 0, maximum: 16 },
        layerIndices: { type: 'array', items: { type: 'number', minimum: 1, maximum: 50000 }, maxItems: 500 },
        namePattern: { type: 'string', minLength: 1, maxLength: 300 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  organize_project_folders: {
    name: 'organize_project_folders',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'مرتب‌سازی خودکار پنل Project در پوشه‌های استاندارد (Comps, Footage, Audio, Solids, Precomps). Auto-organize project items into clean folders.',
    inputSchema: {
      type: 'object',
      properties: {
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 9. Render & Export ===
  get_render_status: {
    name: 'get_render_status',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'بررسی وضعیت صف رندر افترافکت و فایل‌های خروجی. Get live Render Queue status and item progress.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  render_frame_to_image: {
    name: 'render_frame_to_image',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['composition:read'],
    mutating: false,
    idempotent: true,
    description: 'رندر یک فریم با کیفیت کامل و بازگرداندن تصویر به هوش مصنوعی. Render a frame to PNG and return image to agent.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        time: { type: 'number', minimum: 0, maximum: 86400 },
        maxWidth: { type: 'number', minimum: 160, maximum: 3840 }
      },
      additionalProperties: false
    }
  },
  export_comp_as_video: {
    name: 'export_comp_as_video',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    idempotent: false,
    requiresApproval: true,
    description: 'افزودن کامپوزیشن به صف رندر با پریست ویدیو و شروع رندر (نیازمند تأیید کاربر). Queue and render composition to video file.',
    inputSchema: {
      type: 'object',
      required: ['outputPath'],
      properties: {
        ...COMP_TARGET,
        outputPath: { type: 'string', minLength: 1, maxLength: 600 },
        outputModuleTemplate: { type: 'string', minLength: 1, maxLength: 200 },
        renderSettingsTemplate: { type: 'string', minLength: 1, maxLength: 200 },
        startImmediately: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  export_comp_as_gif: {
    name: 'export_comp_as_gif',
    category: 'render',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['render:start'],
    mutating: true,
    idempotent: false,
    requiresApproval: true,
    description: 'آماده‌سازی خروجی رندر برای گیف/پریست سبک (نیازمند تأیید). Queue composition export for GIF/lightweight sequence.',
    inputSchema: {
      type: 'object',
      required: ['outputPath'],
      properties: {
        ...COMP_TARGET,
        outputPath: { type: 'string', minLength: 1, maxLength: 600 },
        outputModuleTemplate: { type: 'string', minLength: 1, maxLength: 200 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  cancel_render: {
    name: 'cancel_render',
    category: 'render',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['render:start'],
    mutating: true,
    idempotent: true,
    description: 'توقف رندر در حال اجرا در Render Queue. Stop an active render in After Effects.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },

  // === 10. Avatar & Panel Presence ===
  show_plan_in_panel: {
    name: 'show_plan_in_panel',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    idempotent: true,
    description: 'نمایش برنامه گام‌به‌گام هوش مصنوعی در پنل MuseMotion برای کاربر. Display step-by-step AI plan inside the panel.',
    inputSchema: {
      type: 'object',
      required: ['title', 'steps'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        steps: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 200 }, minItems: 1, maxItems: 20 }
      },
      additionalProperties: false
    }
  },
  show_progress: {
    name: 'show_progress',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    idempotent: true,
    description: 'به‌روزرسانی نوار پیشرفت و پیام وضعیت زنده در پنل. Update live progress percentage and status message in panel.',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string', minLength: 1, maxLength: 240 },
        progress: { type: 'number', minimum: 0, maximum: 100 },
        state: { type: 'string', enum: ['thinking', 'working', 'loading', 'success', 'idle'] }
      },
      additionalProperties: false
    }
  },
  request_user_approval: {
    name: 'request_user_approval',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    idempotent: false,
    description: 'نمایش کارت تأیید شفاف در پنل با پیش‌نمایش تغییرات برای گرفتن اجازه کاربر. Show rich approval card in panel.',
    inputSchema: {
      type: 'object',
      required: ['title', 'summary'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        summary: { type: 'string', minLength: 1, maxLength: 600 },
        changes: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 200 }, maxItems: 20 }
      },
      additionalProperties: false
    }
  },
  notify_user: {
    name: 'notify_user',
    category: 'avatar',
    executor: 'avatar',
    accessLevel: 'observe_only',
    requiredScopes: ['avatar:control'],
    mutating: false,
    idempotent: false,
    description: 'ارسال پیام یا اعلان واضح به کاربر داخل گفت‌وگوی پنل. Send a clear notification message into the panel conversation.',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string', minLength: 1, maxLength: 800 },
        tone: { type: 'string', enum: ['info', 'success', 'warning', 'error'] }
      },
      additionalProperties: false
    }
  },

  // === 11. Desktop Companion Aliases & File Dialog Helper ===
  mouse_move: {
    name: 'mouse_move',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'حرکت نرم و قابل مشاهده نشانگر Muse روی صفحه (فقط در حالت Full Access). Smoothly move cursor to (x, y).',
    inputSchema: {
      type: 'object',
      required: ['x', 'y'],
      properties: {
        x: { type: 'number', minimum: 0, maximum: 20000 },
        y: { type: 'number', minimum: 0, maximum: 20000 },
        durationMs: { type: 'number', minimum: 0, maximum: 3000 }
      },
      additionalProperties: false
    }
  },
  mouse_click: {
    name: 'mouse_click',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: false,
    description: 'کلیک موس در مختصات مشخص (فقط در پنجره‌های مجاز). Click mouse button at (x, y).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: 0, maximum: 20000 },
        y: { type: 'number', minimum: 0, maximum: 20000 },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        clicks: { type: 'number', minimum: 1, maximum: 3 }
      },
      additionalProperties: false
    }
  },
  mouse_drag: {
    name: 'mouse_drag',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: false,
    description: 'کشیدن و رهاکردن موس بین دو نقطه. Drag mouse from (fromX, fromY) to (toX, toY).',
    inputSchema: {
      type: 'object',
      required: ['fromX', 'fromY', 'toX', 'toY'],
      properties: {
        fromX: { type: 'number', minimum: 0, maximum: 20000 },
        fromY: { type: 'number', minimum: 0, maximum: 20000 },
        toX: { type: 'number', minimum: 0, maximum: 20000 },
        toY: { type: 'number', minimum: 0, maximum: 20000 },
        button: { type: 'string', enum: ['left', 'right'] },
        durationMs: { type: 'number', minimum: 50, maximum: 5000 }
      },
      additionalProperties: false
    }
  },
  press_keys: {
    name: 'press_keys',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: false,
    description: 'فشردن کلید یا میانبر کیبورد (مثلاً ["ctrl","s"]). Press a key or hotkey combination.',
    inputSchema: {
      type: 'object',
      required: ['keys'],
      properties: {
        keys: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 32 }, minItems: 1, maxItems: 5 }
      },
      additionalProperties: false
    }
  },
  list_open_apps: {
    name: 'list_open_apps',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'observe_only',
    requiredScopes: ['computer:observe'],
    mutating: false,
    idempotent: true,
    description: 'فهرست برنامه‌ها و پنجره‌های باز سیستم. List open application windows.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  focus_app: {
    name: 'focus_app',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: true,
    description: 'آوردن پنجره برنامه مجاز به پیش‌زمینه. Focus an allowed application window.',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string', minLength: 1, maxLength: 200 },
        titleContains: { type: 'string', minLength: 1, maxLength: 200 },
        appName: { type: 'string', minLength: 1, maxLength: 120 }
      },
      additionalProperties: false
    }
  },
  open_file_dialog_helper: {
    name: 'open_file_dialog_helper',
    category: 'computer',
    executor: 'companion',
    accessLevel: 'full_access',
    requiredScopes: ['computer:control'],
    mutating: true,
    idempotent: false,
    requiresApproval: true,
    description: 'وارد کردن مسیر فایل مجاز در دیالوگ بازکردن/ذخیره فایل سیستم. Safely type an allowed path into an active OS file dialog.',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: {
        filePath: { type: 'string', minLength: 1, maxLength: 600 },
        confirm: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 12. Batch & Intelligence Helpers ===
  project_health_report: {
    name: 'project_health_report',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read', 'composition:read'],
    mutating: false,
    idempotent: true,
    description: 'گزارش سلامت پروژه (فایل‌های گمشده، آیتم‌های استفاده‌نشده، کامپوزیشن‌های خالی و خطاهای Expression). Inspect project health and missing footage/unused items.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  delete_composition: {
    name: 'delete_composition',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'full_access',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    requiresApproval: true,
    description: 'حذف یک کامپوزیشن از پروژه (نیازمند تأیید کاربر). Delete a composition from the project (requires approval).',
    inputSchema: {
      type: 'object',
      properties: { ...COMP_TARGET, dryRun: { type: 'boolean' } },
      additionalProperties: false
    }
  },
  execute_plan: {
    name: 'execute_plan',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit', 'effect:edit', 'text:edit'],
    mutating: true,
    idempotent: false,
    description: 'اجرای زنجیره‌ای چند دستور افترافکت در یک Undo Group واحد با گزارش هر مرحله و Rollback در صورت خطا. Execute ordered multi-step AE tool plan atomically in one Undo Group.',
    inputSchema: {
      type: 'object',
      required: ['steps'],
      properties: {
        planName: { type: 'string', minLength: 1, maxLength: 200 },
        dryRun: { type: 'boolean' },
        stopOnError: { type: 'boolean' },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            required: ['tool'],
            properties: {
              tool: { type: 'string', minLength: 1, maxLength: 100 },
              arguments: { type: 'object' }
            }
          }
        }
      },
      additionalProperties: false
    }
  },
  get_project_snapshot: {
    name: 'get_project_snapshot',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read', 'composition:read', 'layer:read'],
    mutating: false,
    idempotent: true,
    description: 'گرفتن تصویر کامل ساختاری از پروژه، کامپوزیشن فعال، لایه‌ها، متن‌ها، فونت‌ها و تایم‌لاین برای تحلیل هوشمند. Return comprehensive structured snapshot of the AE project.',
    inputSchema: {
      type: 'object',
      properties: {
        includeLayers: { type: 'boolean' },
        includeEffects: { type: 'boolean' },
        maxLayersPerComp: { type: 'number', minimum: 1, maximum: 500 }
      },
      additionalProperties: false
    }
  },
  find_layers: {
    name: 'find_layers',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['layer:read'],
    mutating: false,
    idempotent: true,
    description: 'جستجوی پیشرفته لایه‌ها بر اساس نام، نوع (text/av/shape/null/camera/light/adjustment)، متن، فونت یا افکت. Find layers across comps by criteria.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        includeAllComps: { type: 'boolean' },
        nameContains: { type: 'string', minLength: 1, maxLength: 200 },
        layerType: { type: 'string', enum: ['text', 'av', 'shape', 'null', 'camera', 'light', 'adjustment', 'solid'] },
        textContains: { type: 'string', minLength: 1, maxLength: 200 },
        fontContains: { type: 'string', minLength: 1, maxLength: 200 },
        effectContains: { type: 'string', minLength: 1, maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  replace_font_everywhere: {
    name: 'replace_font_everywhere',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit'],
    mutating: true,
    idempotent: true,
    requiresApproval: true,
    description: 'تغییر فونت در کل پروژه (با Dry Run و تأیید کاربر). Replace font across all compositions safely.',
    inputSchema: {
      type: 'object',
      required: ['font'],
      properties: {
        font: { type: 'string', minLength: 1, maxLength: 200 },
        fromFont: { type: 'string', minLength: 1, maxLength: 200, description: 'Optional source font filter.' },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  apply_style_to_layers: {
    name: 'apply_style_to_layers',
    category: 'text',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['text:edit', 'layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'اعمال استایل یکپارچه (فونت، اندازه، رنگ، Opacity، Blend Mode) روی چند لایه هم‌زمان. Apply unified typography & visual style to target layers.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        layerIndices: { type: 'array', items: { type: 'number', minimum: 1, maximum: 50000 }, maxItems: 500 },
        namePattern: { type: 'string', minLength: 1, maxLength: 200 },
        font: { type: 'string', minLength: 1, maxLength: 200 },
        fontSize: { type: 'number', minimum: 1, maximum: 2000 },
        color: { type: 'color' },
        opacity: { type: 'number', minimum: 0, maximum: 100 },
        dryRun: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },

  // === 13. Advanced After Effects & 3rd-Party Plugin Control ===
  list_layer_effects: {
    name: 'list_layer_effects',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'فهرست کامل افکت‌ها و پلاگین‌های نصب‌شده روی یک لایه همراه با matchName، وضعیت روشن/خاموش و مقادیر پارامترها. List all effects and 3rd-party plugins on a layer with parameters.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET,
        layerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        layerName: { type: 'string', minLength: 1, maxLength: 300 },
        includeParameters: { type: 'boolean', description: 'Include parameter names and values (default true).' },
        maxParametersPerEffect: { type: 'number', minimum: 1, maximum: 200 }
      },
      additionalProperties: false
    }
  },
  toggle_effect_enabled: {
    name: 'toggle_effect_enabled',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'روشن یا خاموش کردن یک افکت/پلاگین یا همه افکت‌های یک لایه برای مقایسه A/B. Toggle enabled state of one or all effects on a layer.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        effectIndex: { type: 'number', minimum: 1, maximum: 500 },
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        matchName: { type: 'string', minLength: 1, maxLength: 200 },
        allEffects: { type: 'boolean' },
        enabled: { type: 'boolean', description: 'Omit to flip current state.' }
      },
      additionalProperties: false
    }
  },
  batch_set_effect_properties: {
    name: 'batch_set_effect_properties',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: true,
    description: 'تغییر هم‌زمان چند پارامتر یک افکت یا پلاگین شخص ثالث (مثل Deep Glow، Sapphire، Trapcode) در یک Undo Group. Batch set multiple parameters on an effect/plugin in one undo group.',
    inputSchema: {
      type: 'object',
      required: ['properties'],
      properties: {
        ...BASE_LAYER_TARGET,
        effectIndex: { type: 'number', minimum: 1, maximum: 500 },
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        matchName: { type: 'string', minLength: 1, maxLength: 200 },
        autoAdd: { type: 'boolean', description: 'Add the plugin automatically if missing and matchName is given.' },
        time: { type: 'number', minimum: 0, maximum: 86400 },
        properties: { type: 'object', description: 'Key/value map of effect parameter names or matchNames to values.' }
      },
      additionalProperties: false
    }
  },
  copy_effects_between_layers: {
    name: 'copy_effects_between_layers',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'کپی افکت‌ها و زنجیره پلاگین‌ها (با مقادیر و کی‌فریم‌ها و اکسپرشن‌ها) از یک لایه به لایه دیگر. Copy effects/plugins between layers or compositions.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceCompId: { type: 'number', minimum: 1, maximum: 1000000000 },
        sourceCompName: { type: 'string', minLength: 1, maxLength: 300 },
        sourceLayerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        sourceLayerName: { type: 'string', minLength: 1, maxLength: 300 },
        targetCompId: { type: 'number', minimum: 1, maximum: 1000000000 },
        targetCompName: { type: 'string', minLength: 1, maxLength: 300 },
        targetLayerIndex: { type: 'number', minimum: 1, maximum: 50000 },
        targetLayerName: { type: 'string', minLength: 1, maxLength: 300 },
        ...BASE_LAYER_TARGET,
        effectName: { type: 'string', minLength: 1, maxLength: 200 },
        replaceExisting: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  apply_ffx_preset: {
    name: 'apply_ffx_preset',
    category: 'effect',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['effect:edit'],
    mutating: true,
    idempotent: false,
    description: 'اعمال فایل پریست انیمیشن و افکت (.ffx) از مسیرهای مجاز سیستم روی لایه. Apply an .ffx preset file (restricted to allowedPaths) to a target layer.',
    inputSchema: {
      type: 'object',
      required: ['presetPath'],
      properties: {
        ...BASE_LAYER_TARGET,
        presetPath: { type: 'string', minLength: 1, maxLength: 600, description: 'Absolute path to .ffx file inside allowedPaths.' }
      },
      additionalProperties: false
    }
  },
  set_layer_time_remap: {
    name: 'set_layer_time_remap',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'فعال/غیرفعال کردن Time Remapping، تغییر سرعت یا فریز کردن فریم یک لایه. Enable/disable Time Remap, adjust speed percent, or freeze frame.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        enabled: { type: 'boolean' },
        freezeAtTime: { type: 'number', minimum: 0, maximum: 86400 },
        speedPercent: { type: 'number', minimum: 1, maximum: 5000 }
      },
      additionalProperties: false
    }
  },
  set_layer_3d: {
    name: 'set_layer_3d',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: true,
    description: 'تنظیم سوئیچ‌های سه‌بعدی، Motion Blur، Collapse Transformation و Adjustment روی لایه. Toggle 3D layer, motion blur, collapse transformations, and adjustment switches.',
    inputSchema: {
      type: 'object',
      properties: {
        ...BASE_LAYER_TARGET,
        threeD: { type: 'boolean' },
        motionBlur: { type: 'boolean' },
        collapseTransformation: { type: 'boolean' },
        adjustmentLayer: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  get_essential_graphics_properties: {
    name: 'get_essential_graphics_properties',
    category: 'read',
    executor: 'ae',
    accessLevel: 'observe_only',
    requiredScopes: ['project:read'],
    mutating: false,
    idempotent: true,
    description: 'خواندن فهرست کنترل‌های Essential Graphics / MOGRT در کامپوزیشن فعال. Read Essential Graphics / MOGRT template controllers for a composition.',
    inputSchema: {
      type: 'object',
      properties: {
        ...COMP_TARGET
      },
      additionalProperties: false
    }
  },
  add_shape_operator: {
    name: 'add_shape_operator',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'افزودن اپراتورهای Shape Layer مثل Trim Paths، Repeater، Wiggle Paths، Merge Paths و Rounded Corners. Add procedural operators to a Shape Layer.',
    inputSchema: {
      type: 'object',
      required: ['operator'],
      properties: {
        ...BASE_LAYER_TARGET,
        operator: {
          type: 'string',
          enum: ['trim_paths', 'repeater', 'wiggle_paths', 'round_corners', 'merge_paths', 'offset_paths', 'pucker_bloat', 'twist', 'zig_zag', 'stroke', 'fill', 'gradient_fill']
        },
        groupName: { type: 'string', minLength: 1, maxLength: 200 },
        name: { type: 'string', minLength: 1, maxLength: 200 }
      },
      additionalProperties: false
    }
  },
  undo_last_action: {
    name: 'undo_last_action',
    category: 'layer',
    executor: 'ae',
    accessLevel: 'api_edit',
    requiredScopes: ['layer:edit'],
    mutating: true,
    idempotent: false,
    description: 'برگرداندن آخرین عملیات انجام‌شده در After Effects با دستور بومی Undo. Undo the last 1..10 operations in After Effects.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'number', minimum: 1, maximum: 10, description: 'Number of undo steps (default 1).' }
      },
      additionalProperties: false
    }
  }
};

module.exports = { TOOL_EXTENSIONS };
