/*
 * MuseMotion Strict Allowlist Dispatcher (ES3)
 * Arbitrary ExtendScript execution is strictly forbidden.
 */

var MM_Dispatcher = (function () {
    var REGISTRY = {
        // Read & Timeline tools
        'get_project_info': MM_ReadTools.get_project_info,
        'list_compositions': MM_ReadTools.list_compositions,
        'get_composition_info': MM_ReadTools.get_composition_info,
        'open_composition': MM_ReadTools.open_composition,
        'list_layers': MM_ReadTools.list_layers,
        'get_layer_info': MM_ReadTools.get_layer_info,
        'list_text_layers': MM_ReadTools.list_text_layers,
        'list_fonts_used': MM_ReadTools.list_fonts_used,
        'get_selected_layers': MM_ReadTools.get_selected_layers,
        'get_current_time': MM_ReadTools.get_current_time,
        'set_current_time': MM_ReadTools.set_current_time,
        'set_work_area': MM_ReadTools.set_work_area,
        'add_marker': MM_ReadTools.add_marker,
        'list_markers': MM_ReadTools.list_markers,
        'capture_current_frame': MM_ReadTools.capture_current_frame,

        // Audio & Project Asset tools
        'list_project_assets': MM_AudioTools.list_project_assets,
        'add_audio_layer': MM_AudioTools.add_audio_layer,
        'duplicate_layer_at_time': MM_AudioTools.duplicate_layer_at_time,
        'set_layer_timing': MM_AudioTools.set_layer_timing,
        'set_audio_levels': MM_AudioTools.set_audio_levels,
        'get_audio_layer_info': MM_AudioTools.get_audio_layer_info,

        // Text & font tools
        'set_font': MM_TextTools.set_font,
        'set_font_size': MM_TextTools.set_font_size,
        'set_text_color': MM_TextTools.set_text_color,
        'replace_text': MM_TextTools.replace_text,
        'set_text_alignment': MM_TextTools.set_text_alignment,
        'set_tracking': MM_TextTools.set_tracking,
        'set_leading': MM_TextTools.set_leading,

        // Layer tools
        'create_text_layer': MM_LayerTools.create_text_layer,
        'create_solid_layer': MM_LayerTools.create_solid_layer,
        'create_shape_layer': MM_LayerTools.create_shape_layer,
        'duplicate_layer': MM_LayerTools.duplicate_layer,
        'rename_layer': MM_LayerTools.rename_layer,
        'reorder_layer': MM_LayerTools.reorder_layer,
        'set_layer_position': MM_LayerTools.set_layer_position,
        'set_layer_scale': MM_LayerTools.set_layer_scale,
        'set_layer_rotation': MM_LayerTools.set_layer_rotation,
        'set_layer_opacity': MM_LayerTools.set_layer_opacity,
        'set_layer_visibility': MM_LayerTools.set_layer_visibility,
        'set_layer_solo': MM_LayerTools.set_layer_solo,
        'set_layer_shy': MM_LayerTools.set_layer_shy,
        'set_layer_lock': MM_LayerTools.set_layer_lock,
        'delete_layer': MM_LayerTools.delete_layer,
        'precompose_layers': MM_LayerTools.precompose_layers,

        // Effects & animation tools
        'add_effect': MM_EffectTools.add_effect,
        'set_effect_property': MM_EffectTools.set_effect_property,
        'apply_expression_template': MM_EffectTools.apply_expression_template,
        'add_expression': MM_EffectTools.add_expression,
        'remove_expression': MM_EffectTools.remove_expression,
        'add_keyframe': MM_EffectTools.add_keyframe,
        'set_keyframe_value': MM_EffectTools.set_keyframe_value,
        'apply_easy_ease': MM_EffectTools.apply_easy_ease,
        'list_installed_effects': MM_EffectTools.list_installed_effects,
        'inspect_effect_parameters': MM_EffectTools.inspect_effect_parameters,
        'apply_effect_chain': MM_EffectTools.apply_effect_chain,

        // Project, checkpoint & render tools
        'save_project_copy': MM_RenderTools.save_project_copy,
        'save_project': MM_RenderTools.save_project,
        'list_render_queue': MM_RenderTools.list_render_queue,
        'add_to_render_queue': MM_RenderTools.add_to_render_queue,
        'set_render_output': MM_RenderTools.set_render_output,
        'remove_render_queue_item': MM_RenderTools.remove_render_queue_item,
        'start_render': MM_RenderTools.start_render
    };

    function execute(commandJsonStr) {
        var cmd;
        try {
            cmd = MM_JSON.parse(commandJsonStr);
        } catch (parseErr) {
            return MM_JSON.stringify(MM_Utils.makeError('unknown', 'INVALID_COMMAND_JSON', 'Invalid command JSON payload.', parseErr.toString()));
        }

        if (!cmd || typeof cmd !== 'object') {
            return MM_JSON.stringify(MM_Utils.makeError('unknown', 'INVALID_COMMAND', 'Command payload must be a JSON object.'));
        }

        var cmdId = cmd.id ? String(cmd.id) : 'unknown';
        var toolName = cmd.tool ? String(cmd.tool) : '';
        var args = cmd.arguments || {};

        if (!toolName || !REGISTRY.hasOwnProperty(toolName) || typeof REGISTRY[toolName] !== 'function') {
            return MM_JSON.stringify(MM_Utils.makeError(cmdId, 'UNSUPPORTED_TOOL', 'Tool "' + toolName + '" is not in the ExtendScript allowlist.'));
        }

        try {
            var result = REGISTRY[toolName](cmdId, args);
            return MM_JSON.stringify(result);
        } catch (execErr) {
            return MM_JSON.stringify(MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Unhandled ExtendScript error while executing "' + toolName + '".', execErr.toString()));
        }
    }

    function getProjectSummary() {
        try {
            if (!app.project) {
                return MM_JSON.stringify({ ok: false, projectOpen: false });
            }
            var active = MM_Scopes.getActiveComp();
            var projName = app.project.file ? app.project.file.name : 'Untitled Project';
            var selectedCount = 0;
            var textLayerCount = 0;
            if (active) {
                selectedCount = active.selectedLayers ? active.selectedLayers.length : 0;
                var li;
                for (li = 1; li <= active.numLayers; li++) {
                    if (MM_Utils.isTextLayer(active.layer(li))) {
                        textLayerCount++;
                    }
                }
            }
            return MM_JSON.stringify({
                ok: true,
                projectOpen: true,
                appVersion: app.version,
                projectName: projName,
                numItems: app.project.numItems,
                selectedCount: selectedCount,
                textLayerCount: textLayerCount,
                activeComp: active ? { id: active.id, name: active.name, time: active.time, duration: active.duration } : null
            });
        } catch (e) {
            return MM_JSON.stringify({ ok: false, error: e.toString() });
        }
    }

    return {
        execute: execute,
        getProjectSummary: getProjectSummary
    };
})();

function MuseMotion_Ping() {
    return MM_JSON.stringify({ ok: true, engine: 'MuseMotion ExtendScript', appVersion: app.version });
}

function MuseMotion_GetProjectSummary() {
    return MM_Dispatcher.getProjectSummary();
}

function MuseMotion_Execute(commandJsonStr) {
    return MM_Dispatcher.execute(commandJsonStr);
}
