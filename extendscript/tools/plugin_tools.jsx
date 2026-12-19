/*
 * MuseMotion Advanced After Effects & 3rd-Party Plugin Tools (ES3)
 * Covers: layer effects inspection, A/B toggle, batch parameter editing,
 * effect chain copying, .ffx preset application, time remapping,
 * 3D layer & material switches, Essential Graphics (MOGRT) inspection,
 * and Shape Layer procedural operators (Trim Paths, Repeater, etc.).
 */

var MM_PluginTools = (function () {
    function _findEffectOnLayer(layer, args) {
        var parade = null;
        try { parade = layer.property('ADBE Effect Parade'); } catch (e) { parade = null; }
        if (!parade || parade.numProperties === 0) return null;

        if (args.effectIndex !== undefined && args.effectIndex !== null) {
            var idx = parseInt(args.effectIndex, 10);
            if (idx >= 1 && idx <= parade.numProperties) {
                return parade.property(idx);
            }
            return null;
        }
        var targetName = args.effectName ? MM_Utils.toLower(MM_Utils.trimStr(String(args.effectName))) : '';
        var targetMatch = args.matchName ? MM_Utils.toLower(MM_Utils.trimStr(String(args.matchName))) : '';
        var i, fx;
        for (i = 1; i <= parade.numProperties; i++) {
            fx = parade.property(i);
            if (targetMatch && MM_Utils.toLower(fx.matchName) === targetMatch) return fx;
            if (targetName && MM_Utils.toLower(fx.name) === targetName) return fx;
        }
        for (i = 1; i <= parade.numProperties; i++) {
            fx = parade.property(i);
            if (targetMatch && MM_Utils.toLower(fx.matchName).indexOf(targetMatch) !== -1) return fx;
            if (targetName && MM_Utils.toLower(fx.name).indexOf(targetName) !== -1) return fx;
        }
        return null;
    }

    function _findEffectProperty(effectGroup, propNameOrMatch) {
        var needle = MM_Utils.toLower(MM_Utils.trimStr(String(propNameOrMatch || '')));
        if (!needle || !effectGroup) return null;
        var i, p;
        for (i = 1; i <= effectGroup.numProperties; i++) {
            p = effectGroup.property(i);
            if (!p) continue;
            if (MM_Utils.toLower(p.name) === needle || MM_Utils.toLower(p.matchName) === needle) return p;
        }
        for (i = 1; i <= effectGroup.numProperties; i++) {
            p = effectGroup.property(i);
            if (!p) continue;
            if (MM_Utils.toLower(p.name).indexOf(needle) !== -1 || MM_Utils.toLower(p.matchName).indexOf(needle) !== -1) return p;
        }
        return null;
    }

    function list_layer_effects(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No matching or active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found in "' + comp.name + '".');

        var parade = null;
        try { parade = layer.property('ADBE Effect Parade'); } catch (e) { parade = null; }
        var includeParams = args.includeParameters !== false;
        var maxParams = args.maxParametersPerEffect ? parseInt(args.maxParametersPerEffect, 10) : 40;
        var effects = [];

        if (parade) {
            var i, fx, entry, j, p, params;
            for (i = 1; i <= parade.numProperties; i++) {
                fx = parade.property(i);
                entry = {
                    index: i,
                    name: fx.name,
                    matchName: fx.matchName,
                    enabled: fx.enabled ? true : false,
                    numParameters: fx.numProperties || 0
                };
                if (includeParams) {
                    params = [];
                    for (j = 1; j <= fx.numProperties && params.length < maxParams; j++) {
                        p = fx.property(j);
                        if (!p) continue;
                        var pInfo = {
                            index: j,
                            name: p.name,
                            matchName: p.matchName,
                            isModified: p.isModified ? true : false
                        };
                        try {
                            if (p.propertyType === PropertyType.PROPERTY) {
                                pInfo.numKeys = p.numKeys || 0;
                                pInfo.hasExpression = (p.expression && p.expression.length > 0) ? true : false;
                                pInfo.value = MM_Utils.safeValueSnapshot(p.value);
                            }
                        } catch (pe) {}
                        params.push(pInfo);
                    }
                    entry.parameters = params;
                }
                effects.push(entry);
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            'تعداد ' + effects.length + ' افکت روی لایه "' + layer.name + '" خوانده شد.',
            0,
            0,
            [],
            effects,
            { compId: comp.id, compName: comp.name, layerIndex: layer.index, layerName: layer.name, effects: effects }
        );
    }

    function toggle_effect_enabled(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No matching or active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer "' + layer.name + '" is locked.');

        var parade = null;
        try { parade = layer.property('ADBE Effect Parade'); } catch (e) { parade = null; }
        if (!parade || parade.numProperties === 0) {
            return MM_Utils.makeSuccess(cmdId, 'این لایه افکتی ندارد.', 0, 0, ['No effects on layer.'], []);
        }

        var toggleAll = args.allEffects === true || (!args.effectName && !args.matchName && args.effectIndex === undefined);
        var targets = [];
        if (toggleAll) {
            var k;
            for (k = 1; k <= parade.numProperties; k++) targets.push(parade.property(k));
        } else {
            var fx = _findEffectOnLayer(layer, args);
            if (!fx) return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'Requested effect was not found on layer.');
            targets.push(fx);
        }

        var dryRun = args.dryRun === true;
        var details = [];
        var changed = 0;
        var t, targetEnabled, prev;

        if (!dryRun) app.beginUndoGroup('MuseMotion: Toggle Effect Enabled');
        try {
            for (t = 0; t < targets.length; t++) {
                prev = targets[t].enabled ? true : false;
                if (typeof args.enabled === 'boolean') {
                    targetEnabled = args.enabled;
                } else {
                    targetEnabled = !prev;
                }
                if (!dryRun) {
                    targets[t].enabled = targetEnabled;
                }
                changed++;
                details.push({ name: targets[t].name, matchName: targets[t].matchName, previous: prev, next: targetEnabled });
            }
        } finally {
            if (!dryRun) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + 'وضعیت ' + changed + ' افکت روی لایه "' + layer.name + '" تغییر کرد.',
            dryRun ? 0 : changed,
            0,
            [],
            details,
            { dryRun: dryRun, layerName: layer.name, effects: details },
            { plannedChanges: changed }
        );
    }

    function batch_set_effect_properties(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No matching or active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer "' + layer.name + '" is locked.');

        var fx = _findEffectOnLayer(layer, args);
        if (!fx) {
            // Optionally add effect on the fly when matchName is provided and autoAdd is true
            if (args.autoAdd === true && args.matchName) {
                var parade = layer.property('ADBE Effect Parade');
                if (parade && parade.canAddProperty(String(args.matchName))) {
                    if (args.dryRun !== true) {
                        app.beginUndoGroup('MuseMotion: Batch Set Effect Properties');
                        try { fx = parade.addProperty(String(args.matchName)); } finally { app.endUndoGroup(); }
                    }
                }
            }
            if (!fx) return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'Target effect/plugin not found on layer.');
        }

        var propsMap = args.properties;
        if (!propsMap || typeof propsMap !== 'object') {
            return MM_Utils.makeError(cmdId, 'VALIDATION_ERROR', 'properties object is required.');
        }

        var dryRun = args.dryRun === true;
        var atTime = (args.time !== undefined && args.time !== null) ? Number(args.time) : null;
        var changed = 0;
        var skipped = 0;
        var warnings = [];
        var details = [];
        var key, prop, val;

        if (!dryRun) app.beginUndoGroup('MuseMotion: Batch Set Effect Properties');
        try {
            for (key in propsMap) {
                if (!propsMap.hasOwnProperty(key)) continue;
                val = propsMap[key];
                prop = _findEffectProperty(fx, key);
                if (!prop) {
                    skipped++;
                    warnings.push('پارامتر پیدا نشد: ' + key);
                    continue;
                }
                var prevVal = null;
                try { prevVal = MM_Utils.safeValueSnapshot(prop.value); } catch (e0) {}
                if (!dryRun) {
                    try {
                        MM_Utils.setPropertyValueSafe(prop, val, atTime);
                        changed++;
                        details.push({ parameter: prop.name, matchName: prop.matchName, previous: prevVal, next: val });
                    } catch (setErr) {
                        skipped++;
                        warnings.push('خطا در تغییر "' + prop.name + '": ' + setErr.toString());
                    }
                } else {
                    changed++;
                    details.push({ parameter: prop.name, matchName: prop.matchName, previous: prevVal, next: val });
                }
            }
        } finally {
            if (!dryRun) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + changed + ' پارامتر از افکت "' + fx.name + '" تنظیم شد.',
            dryRun ? 0 : changed,
            skipped,
            warnings,
            details,
            { dryRun: dryRun, effectName: fx.name, matchName: fx.matchName, changes: details },
            { plannedChanges: changed }
        );
    }

    function copy_effects_between_layers(cmdId, args) {
        var srcComp = MM_Scopes.findComp({ compId: args.sourceCompId, compName: args.sourceCompName }) || MM_Scopes.getActiveComp();
        if (!srcComp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'Source composition not found.');
        var srcLayer = MM_Scopes.findLayerInComp(srcComp, { layerIndex: args.sourceLayerIndex, layerName: args.sourceLayerName });
        if (!srcLayer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Source layer not found.');

        var dstComp = MM_Scopes.findComp({ compId: args.targetCompId || args.compId, compName: args.targetCompName || args.compName }) || srcComp;
        var dstLayer = MM_Scopes.findLayerInComp(dstComp, { layerIndex: args.targetLayerIndex || args.layerIndex, layerName: args.targetLayerName || args.layerName });
        if (!dstLayer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (dstLayer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer "' + dstLayer.name + '" is locked.');

        var srcParade = srcLayer.property('ADBE Effect Parade');
        var dstParade = dstLayer.property('ADBE Effect Parade');
        if (!srcParade || srcParade.numProperties === 0) {
            return MM_Utils.makeSuccess(cmdId, 'لایه مبدأ هیچ افکتی برای کپی ندارد.', 0, 0, [], []);
        }
        if (!dstParade) {
            return MM_Utils.makeError(cmdId, 'UNSUPPORTED_LAYER', 'Target layer does not support effects.');
        }

        var dryRun = args.dryRun === true;
        var filterName = args.effectName ? MM_Utils.toLower(String(args.effectName)) : '';
        var copied = 0;
        var skipped = 0;
        var warnings = [];
        var details = [];
        var i, sfx, dfx, j, sp, dp;

        if (!dryRun) app.beginUndoGroup('MuseMotion: Copy Effects Between Layers');
        try {
            if (!dryRun && args.replaceExisting === true) {
                while (dstParade.numProperties > 0) {
                    dstParade.property(1).remove();
                }
            }
            for (i = 1; i <= srcParade.numProperties; i++) {
                sfx = srcParade.property(i);
                if (filterName && MM_Utils.toLower(sfx.name).indexOf(filterName) === -1 && MM_Utils.toLower(sfx.matchName).indexOf(filterName) === -1) {
                    continue;
                }
                if (!dstParade.canAddProperty(sfx.matchName)) {
                    skipped++;
                    warnings.push('امکان افزودن افکت "' + sfx.name + '" وجود ندارد.');
                    continue;
                }
                if (!dryRun) {
                    dfx = dstParade.addProperty(sfx.matchName);
                    try { dfx.name = sfx.name; } catch (ne) {}
                    try { dfx.enabled = sfx.enabled; } catch (ee) {}
                    for (j = 1; j <= sfx.numProperties && j <= dfx.numProperties; j++) {
                        sp = sfx.property(j);
                        dp = dfx.property(j);
                        if (!sp || !dp || sp.propertyType !== PropertyType.PROPERTY) continue;
                        try {
                            if (sp.numKeys > 0) {
                                var k;
                                for (k = 1; k <= sp.numKeys; k++) {
                                    dp.setValueAtTime(sp.keyTime(k), sp.keyValue(k));
                                }
                            } else if (sp.canSetExpression !== false) {
                                dp.setValue(sp.value);
                            }
                            if (sp.expression && sp.expression.length > 0 && dp.canSetExpression) {
                                dp.expression = sp.expression;
                            }
                        } catch (ce) {}
                    }
                }
                copied++;
                details.push({ name: sfx.name, matchName: sfx.matchName });
            }
        } finally {
            if (!dryRun) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + copied + ' افکت از "' + srcLayer.name + '" به "' + dstLayer.name + '" کپی شد.',
            dryRun ? 0 : copied,
            skipped,
            warnings,
            details,
            { dryRun: dryRun, sourceLayer: srcLayer.name, targetLayer: dstLayer.name, effects: details },
            { plannedChanges: copied }
        );
    }

    function apply_ffx_preset(cmdId, args) {
        var presetPath = args.presetPath ? String(args.presetPath) : '';
        if (!presetPath) return MM_Utils.makeError(cmdId, 'VALIDATION_ERROR', 'presetPath is required.');
        var f = new File(presetPath);
        if (!f.exists) return MM_Utils.makeError(cmdId, 'FILE_NOT_FOUND', 'Preset file (.ffx) does not exist.');

        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer is locked.');

        var dryRun = args.dryRun === true;
        if (!dryRun) {
            app.beginUndoGroup('MuseMotion: Apply FFX Preset');
            try {
                // Deselect others safely, apply preset, then restore selection
                var prevSel = [];
                var i;
                for (i = 0; i < comp.selectedLayers.length; i++) prevSel.push(comp.selectedLayers[i]);
                for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
                layer.selected = true;
                layer.applyPreset(f);
                layer.selected = false;
                for (i = 0; i < prevSel.length; i++) {
                    try { prevSel[i].selected = true; } catch (re) {}
                }
            } finally {
                app.endUndoGroup();
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + 'پریست "' + f.name + '" روی لایه "' + layer.name + '" اعمال شد.',
            dryRun ? 0 : 1,
            0,
            [],
            [{ layerName: layer.name, preset: f.name }],
            { dryRun: dryRun, layerName: layer.name, presetName: f.name },
            { plannedChanges: 1 }
        );
    }

    function set_layer_time_remap(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer is locked.');
        if (!layer.canSetTimeRemapEnabled) {
            return MM_Utils.makeError(cmdId, 'UNSUPPORTED_LAYER', 'Layer "' + layer.name + '" does not support Time Remapping.');
        }

        var enabled = args.enabled !== false;
        var dryRun = args.dryRun === true;
        var details = { layerName: layer.name, enabled: enabled };

        if (!dryRun) {
            app.beginUndoGroup('MuseMotion: Set Time Remap');
            try {
                layer.timeRemapEnabled = enabled;
                if (enabled && args.freezeAtTime !== undefined && args.freezeAtTime !== null) {
                    var tr = layer.property('ADBE Time Remapping');
                    if (tr) {
                        while (tr.numKeys > 0) tr.removeKey(1);
                        tr.setValue(Number(args.freezeAtTime));
                        details.freezeAtTime = Number(args.freezeAtTime);
                    }
                } else if (enabled && args.speedPercent !== undefined && args.speedPercent !== null) {
                    var spd = Number(args.speedPercent);
                    if (spd > 0) {
                        layer.stretch = (100 / spd) * 100;
                        details.speedPercent = spd;
                    }
                }
            } finally {
                app.endUndoGroup();
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + 'تنظیمات Time Remap لایه "' + layer.name + '" به‌روز شد.',
            dryRun ? 0 : 1,
            0,
            [],
            [details],
            details,
            { plannedChanges: 1 }
        );
    }

    function set_layer_3d(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer is locked.');

        var dryRun = args.dryRun === true;
        var warnings = [];
        var changed = 0;

        if (!dryRun) {
            app.beginUndoGroup('MuseMotion: Set Layer 3D Switches');
            try {
                if (typeof args.threeD === 'boolean') {
                    try { layer.threeDLayer = args.threeD; changed++; } catch (e1) { warnings.push('3D switch unsupported on this layer.'); }
                }
                if (typeof args.motionBlur === 'boolean') {
                    try { layer.motionBlur = args.motionBlur; changed++; } catch (e2) { warnings.push('Motion blur unsupported on this layer.'); }
                }
                if (typeof args.collapseTransformation === 'boolean') {
                    try { layer.collapseTransformation = args.collapseTransformation; changed++; } catch (e3) { warnings.push('Collapse transformation unsupported on this layer.'); }
                }
                if (typeof args.adjustmentLayer === 'boolean') {
                    try { layer.adjustmentLayer = args.adjustmentLayer; changed++; } catch (e4) { warnings.push('Adjustment switch unsupported on this layer.'); }
                }
            } finally {
                app.endUndoGroup();
            }
        } else {
            changed = 1;
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + 'تنظیمات سه‌بعدی و سوئیچ‌های لایه "' + layer.name + '" اعمال شد.',
            dryRun ? 0 : changed,
            0,
            warnings,
            [{ layerName: layer.name, threeD: layer.threeDLayer, motionBlur: layer.motionBlur }],
            { layerName: layer.name, threeD: layer.threeDLayer, motionBlur: layer.motionBlur },
            { plannedChanges: changed }
        );
    }

    function get_essential_graphics_properties(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active composition found.');

        var out = [];
        var warnings = [];
        try {
            var name = comp.motionGraphicsTemplateName || '';
            var cnt = comp.motionGraphicsTemplateControllerCount || 0;
            var i;
            for (i = 1; i <= cnt; i++) {
                var cName = '';
                try { cName = comp.getMotionGraphicsTemplateControllerName(i); } catch (e1) { cName = 'Controller ' + i; }
                out.push({ index: i, name: cName });
            }
            return MM_Utils.makeSuccess(
                cmdId,
                'تعداد ' + out.length + ' کنترل Essential Graphics در کامپ "' + comp.name + '" یافت شد.',
                0,
                0,
                warnings,
                out,
                { compId: comp.id, compName: comp.name, templateName: name, controllers: out }
            );
        } catch (err) {
            return MM_Utils.makeSuccess(
                cmdId,
                'این نسخه از After Effects API کامل Essential Graphics را برنگرداند.',
                0,
                0,
                [err.toString()],
                [],
                { compId: comp.id, compName: comp.name, controllers: [] }
            );
        }
    }

    function add_shape_operator(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer is locked.');

        var OPERATOR_MAP = {
            'trim_paths': 'ADBE Vector Filter - Trim',
            'repeater': 'ADBE Vector Filter - Repeater',
            'wiggle_paths': 'ADBE Vector Filter - Roughen',
            'round_corners': 'ADBE Vector Filter - RC',
            'merge_paths': 'ADBE Vector Filter - Merge',
            'offset_paths': 'ADBE Vector Filter - Offset',
            'pucker_bloat': 'ADBE Vector Filter - PB',
            'twist': 'ADBE Vector Filter - Twist',
            'zig_zag': 'ADBE Vector Filter - Zigzag',
            'stroke': 'ADBE Vector Graphic - Stroke',
            'fill': 'ADBE Vector Graphic - Fill',
            'gradient_fill': 'ADBE Vector Graphic - G-Fill'
        };

        var opKey = MM_Utils.toLower(String(args.operator || 'trim_paths'));
        var matchName = OPERATOR_MAP[opKey];
        if (!matchName) {
            return MM_Utils.makeError(cmdId, 'VALIDATION_ERROR', 'Unsupported shape operator: ' + opKey);
        }

        var contents = null;
        try { contents = layer.property('ADBE Root Vectors Group'); } catch (e) { contents = null; }
        if (!contents) {
            return MM_Utils.makeError(cmdId, 'UNSUPPORTED_LAYER', 'Layer "' + layer.name + '" is not a Shape Layer.');
        }

        var dryRun = args.dryRun === true;
        var addedName = matchName;
        if (!dryRun) {
            app.beginUndoGroup('MuseMotion: Add Shape Operator');
            try {
                var targetGroup = contents;
                if (args.groupName) {
                    var gi, g;
                    for (gi = 1; gi <= contents.numProperties; gi++) {
                        g = contents.property(gi);
                        if (g && MM_Utils.toLower(g.name) === MM_Utils.toLower(String(args.groupName))) {
                            targetGroup = g.property('ADBE Vectors Group') || contents;
                            break;
                        }
                    }
                }
                var added = targetGroup.addProperty(matchName);
                addedName = added.name;
                if (args.name) added.name = String(args.name);
            } finally {
                app.endUndoGroup();
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            (dryRun ? '[پیش‌نمایش] ' : '') + 'اپراتور "' + opKey + '" به Shape Layer "' + layer.name + '" اضافه شد.',
            dryRun ? 0 : 1,
            0,
            [],
            [{ layerName: layer.name, operator: opKey, matchName: matchName, name: addedName }],
            { layerName: layer.name, operator: opKey, matchName: matchName, name: addedName },
            { plannedChanges: 1 }
        );
    }

    function undo_last_action(cmdId, args) {
        var steps = (args && args.steps) ? parseInt(args.steps, 10) : 1;
        if (isNaN(steps) || steps < 1) steps = 1;
        if (steps > 10) steps = 10;
        var undoMenuId = 16;
        try {
            var foundId = app.findMenuCommandId('Undo');
            if (foundId && foundId > 0) undoMenuId = foundId;
        } catch (fe) {}
        var undone = 0;
        var i;
        for (i = 0; i < steps; i++) {
            try {
                app.executeCommand(undoMenuId);
                undone++;
            } catch (ue) {
                break;
            }
        }
        return MM_Utils.makeSuccess(
            cmdId,
            'تعداد ' + undone + ' مرحله عملیات قبلی در After Effects برگردانده شد (Undo).',
            undone,
            0,
            [],
            [{ stepsRequested: steps, stepsUndone: undone }],
            { stepsRequested: steps, stepsUndone: undone }
        );
    }

    return {
        list_layer_effects: list_layer_effects,
        toggle_effect_enabled: toggle_effect_enabled,
        batch_set_effect_properties: batch_set_effect_properties,
        copy_effects_between_layers: copy_effects_between_layers,
        apply_ffx_preset: apply_ffx_preset,
        set_layer_time_remap: set_layer_time_remap,
        set_layer_3d: set_layer_3d,
        get_essential_graphics_properties: get_essential_graphics_properties,
        add_shape_operator: add_shape_operator,
        undo_last_action: undo_last_action
    };
})();
