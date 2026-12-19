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
        'start_render': MM_RenderTools.start_render,

        // Extended Tools (Groups 1-12)
        'create_composition': MM_ExtendedTools.create_composition,
        'duplicate_composition': MM_ExtendedTools.duplicate_composition,
        'set_composition_settings': MM_ExtendedTools.set_composition_settings,
        'import_asset': MM_ExtendedTools.import_asset,
        'relink_missing_footage': MM_ExtendedTools.relink_missing_footage,
        'collect_files': MM_ExtendedTools.collect_files,
        'create_adjustment_layer': MM_ExtendedTools.create_adjustment_layer,
        'create_null_layer': MM_ExtendedTools.create_null_layer,
        'create_camera_layer': MM_ExtendedTools.create_camera_layer,
        'create_light_layer': MM_ExtendedTools.create_light_layer,
        'set_layer_parent': MM_ExtendedTools.set_layer_parent,
        'set_blend_mode': MM_ExtendedTools.set_blend_mode,
        'set_track_matte': MM_ExtendedTools.set_track_matte,
        'split_layer': MM_ExtendedTools.split_layer,
        'set_layer_quality': MM_ExtendedTools.set_layer_quality,
        'set_layer_anchor': MM_ExtendedTools.set_layer_anchor,
        'delete_keyframe': MM_ExtendedTools.delete_keyframe,
        'list_keyframes': MM_ExtendedTools.list_keyframes,
        'set_keyframe_interpolation': MM_ExtendedTools.set_keyframe_interpolation,
        'get_expression': MM_ExtendedTools.get_expression,
        'apply_animation_preset': MM_ExtendedTools.apply_animation_preset,
        'copy_animation_between_layers': MM_ExtendedTools.copy_animation_between_layers,
        'list_installed_fonts': MM_ExtendedTools.list_installed_fonts,
        'set_text_animator': MM_ExtendedTools.set_text_animator,
        'animate_text_in': MM_ExtendedTools.animate_text_in,
        'animate_text_out': MM_ExtendedTools.animate_text_out,
        'remove_effect': MM_ExtendedTools.remove_effect,
        'add_mask': MM_ExtendedTools.add_mask,
        'set_mask_path': MM_ExtendedTools.set_mask_path,
        'set_mask_feather': MM_ExtendedTools.set_mask_feather,
        'set_mask_expansion': MM_ExtendedTools.set_mask_expansion,
        'apply_color_correction': MM_ExtendedTools.apply_color_correction,
        'apply_blur_sharpen': MM_ExtendedTools.apply_blur_sharpen,
        'apply_glow': MM_ExtendedTools.apply_glow,
        'apply_drop_shadow': MM_ExtendedTools.apply_drop_shadow,
        'apply_grain': MM_ExtendedTools.apply_grain,
        'apply_vignette': MM_ExtendedTools.apply_vignette,
        'apply_chroma_key': MM_ExtendedTools.apply_chroma_key,
        'list_audio_layers': MM_ExtendedTools.list_audio_layers,
        'detect_audio_peaks_and_beats': MM_ExtendedTools.detect_audio_peaks_and_beats,
        'add_markers_from_beats': MM_ExtendedTools.add_markers_from_beats,
        'place_sfx_at_times': MM_ExtendedTools.place_sfx_at_times,
        'capture_frame': MM_ExtendedTools.capture_frame,
        'capture_frames': MM_ExtendedTools.capture_frames,
        'get_waveform_or_audio_summary': MM_ExtendedTools.get_waveform_or_audio_summary,
        'analyze_scene_cuts': MM_ExtendedTools.analyze_scene_cuts,
        'get_layer_thumbnail': MM_ExtendedTools.get_layer_thumbnail,
        'delete_marker': MM_ExtendedTools.delete_marker,
        'add_guide': MM_ExtendedTools.add_guide,
        'label_layers': MM_ExtendedTools.label_layers,
        'organize_project_folders': MM_ExtendedTools.organize_project_folders,
        'get_render_status': MM_ExtendedTools.get_render_status,
        'render_frame_to_image': MM_ExtendedTools.render_frame_to_image,
        'export_comp_as_video': MM_ExtendedTools.export_comp_as_video,
        'export_comp_as_gif': MM_ExtendedTools.export_comp_as_gif,
        'cancel_render': MM_ExtendedTools.cancel_render,
        'execute_plan': MM_ExtendedTools.execute_plan,
        'project_health_report': MM_ExtendedTools.project_health_report,
        'delete_composition': MM_ExtendedTools.delete_composition,
        'get_project_snapshot': MM_ExtendedTools.get_project_snapshot,
        'find_layers': MM_ExtendedTools.find_layers,
        'replace_font_everywhere': MM_ExtendedTools.replace_font_everywhere,
        'apply_style_to_layers': MM_ExtendedTools.apply_style_to_layers,

        // Advanced AE & 3rd-Party Plugin Tools
        'list_layer_effects': MM_PluginTools.list_layer_effects,
        'toggle_effect_enabled': MM_PluginTools.toggle_effect_enabled,
        'batch_set_effect_properties': MM_PluginTools.batch_set_effect_properties,
        'copy_effects_between_layers': MM_PluginTools.copy_effects_between_layers,
        'apply_ffx_preset': MM_PluginTools.apply_ffx_preset,
        'set_layer_time_remap': MM_PluginTools.set_layer_time_remap,
        'set_layer_3d': MM_PluginTools.set_layer_3d,
        'get_essential_graphics_properties': MM_PluginTools.get_essential_graphics_properties,
        'add_shape_operator': MM_PluginTools.add_shape_operator,
        'undo_last_action': MM_PluginTools.undo_last_action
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
