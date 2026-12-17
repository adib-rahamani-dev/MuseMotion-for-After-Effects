/*
 * MuseMotion Layer Creation & Transform Tools (ES3)
 * Tools:
 * - create_text_layer
 * - create_solid_layer
 * - create_shape_layer
 * - duplicate_layer
 * - rename_layer
 * - set_layer_position
 * - set_layer_scale
 * - set_layer_rotation
 * - set_layer_opacity
 * - set_layer_visibility
 * - precompose_layers
 */

var MM_LayerTools = (function () {
    function createTextLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var dryRun = Boolean(args && args.dryRun);
        var text = (args && args.text !== undefined) ? String(args.text) : 'MuseMotion Text';
        var name = (args && args.name) ? String(args.name) : null;

        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create text layer in "' + comp.name + '".', 0, 0, [], [{
                compName: comp.name,
                status: 'dry_run_planned',
                action: 'create_text_layer',
                text: text,
                name: name || text
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var layer;
        try {
            app.beginUndoGroup('MuseMotion: Create Text Layer');
            undoOpen = true;
            layer = comp.layers.addText(text);
            if (name) {
                layer.name = name;
            }
            var textProp = layer.property('ADBE Text Properties').property('ADBE Text Document');
            var td = textProp.value;
            var changedTd = false;
            if (args && args.font) {
                td.font = String(args.font);
                changedTd = true;
            }
            if (args && args.fontSize !== undefined && isFinite(Number(args.fontSize)) && Number(args.fontSize) > 0) {
                td.fontSize = Number(args.fontSize);
                changedTd = true;
            }
            if (args && args.color !== undefined) {
                td.applyFill = true;
                td.fillColor = MM_Utils.normalizeColor(args.color);
                changedTd = true;
            }
            if (changedTd) {
                textProp.setValue(td);
            }
            if (args && MM_JSON.isArray(args.position)) {
                var posProp = layer.property('ADBE Transform Group').property('ADBE Position');
                posProp.setValue(args.position);
            }
            if (args && args.startTime !== undefined && isFinite(Number(args.startTime))) {
                layer.startTime = Number(args.startTime);
            }
            if (args && args.duration !== undefined && isFinite(Number(args.duration)) && Number(args.duration) > 0) {
                layer.outPoint = layer.inPoint + Number(args.duration);
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed to create text layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Created text layer "' + layer.name + '" in "' + comp.name + '".', 1, 0, [], [{
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            status: 'created'
        }], { compName: comp.name, layerIndex: layer.index, layerName: layer.name });
    }

    function createSolidLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var dryRun = Boolean(args && args.dryRun);
        var name = (args && args.name) ? String(args.name) : 'MuseMotion Solid';
        var width = (args && args.width !== undefined) ? Number(args.width) : comp.width;
        var height = (args && args.height !== undefined) ? Number(args.height) : comp.height;
        var pixelAspect = (args && args.pixelAspect !== undefined) ? Number(args.pixelAspect) : comp.pixelAspect;
        var duration = (args && args.duration !== undefined) ? Number(args.duration) : comp.duration;
        var rgb;
        try {
            rgb = (args && args.color !== undefined) ? MM_Utils.normalizeColor(args.color) : [0.08, 0.08, 0.1];
        } catch (ce) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', ce.message, ce.toString());
        }

        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create solid layer "' + name + '" in "' + comp.name + '".', 0, 0, [], [{
                compName: comp.name,
                status: 'dry_run_planned',
                action: 'create_solid_layer',
                name: name,
                width: width,
                height: height
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var layer;
        try {
            app.beginUndoGroup('MuseMotion: Create Solid Layer');
            undoOpen = true;
            layer = comp.layers.addSolid(rgb, name, width, height, pixelAspect, duration);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed to create solid layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Created solid layer "' + layer.name + '" in "' + comp.name + '".', 1, 0, [], [{
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            status: 'created'
        }], { compName: comp.name, layerIndex: layer.index, layerName: layer.name });
    }

    function createShapeLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var dryRun = Boolean(args && args.dryRun);
        var name = (args && args.name) ? String(args.name) : 'MuseMotion Shape';
        var shapeType = (args && args.shape) ? MM_Utils.toLower(String(args.shape)) : 'rectangle';
        var size = (args && MM_JSON.isArray(args.size)) ? args.size : [200, 200];
        var fillRgb = [1, 0.45, 0.1];
        try {
            if (args && args.fillColor !== undefined) {
                fillRgb = MM_Utils.normalizeColor(args.fillColor);
            }
        } catch (ce) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', ce.message, ce.toString());
        }

        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create shape layer "' + name + '" (' + shapeType + ') in "' + comp.name + '".', 0, 0, [], [{
                compName: comp.name,
                status: 'dry_run_planned',
                action: 'create_shape_layer',
                name: name,
                shape: shapeType
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var layer;
        try {
            app.beginUndoGroup('MuseMotion: Create Shape Layer');
            undoOpen = true;
            layer = comp.layers.addShape();
            layer.name = name;

            if (shapeType !== 'empty') {
                var contents = layer.property('ADBE Root Vectors Group');
                var grp = contents.addProperty('ADBE Vector Group');
                grp.name = 'Shape 1';
                var grpVectors = grp.property('ADBE Vectors Group');
                if (shapeType === 'ellipse') {
                    var ellipse = grpVectors.addProperty('ADBE Vector Shape - Ellipse');
                    ellipse.property('ADBE Vector Ellipse Size').setValue([Number(size[0]), Number(size[1])]);
                } else {
                    var rect = grpVectors.addProperty('ADBE Vector Shape - Rect');
                    rect.property('ADBE Vector Rect Size').setValue([Number(size[0]), Number(size[1])]);
                    if (args && args.roundness !== undefined) {
                        rect.property('ADBE Vector Rect Roundness').setValue(Number(args.roundness));
                    }
                }
                var fill = grpVectors.addProperty('ADBE Vector Graphic - Fill');
                fill.property('ADBE Vector Fill Color').setValue([fillRgb[0], fillRgb[1], fillRgb[2], 1]);
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed to create shape layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Created shape layer "' + layer.name + '" in "' + comp.name + '".', 1, 0, [], [{
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            status: 'created'
        }], { compName: comp.name, layerIndex: layer.index, layerName: layer.name });
    }

    function resolveTargetsOrSingle(args, defaultScope) {
        if (args && (args.layerIndex !== undefined || args.layerName) && !args.scope) {
            var comp = MM_Scopes.findComp(args);
            if (!comp) {
                return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active or specified composition found.' };
            }
            var layer = MM_Scopes.findLayerInComp(comp, args);
            if (!layer) {
                return { ok: false, code: 'LAYER_NOT_FOUND', message: 'Specified layer not found in "' + comp.name + '".' };
            }
            return { ok: true, targets: [{ comp: comp, layer: layer }], warnings: [] };
        }
        return MM_Scopes.resolveTargets(args, { defaultScope: defaultScope || 'selected_layers' });
    }

    function duplicateLayer(cmdId, args) {
        var resolved = resolveTargetsOrSingle(args, 'selected_layers');
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var dryRun = Boolean(args && args.dryRun);
        var targets = resolved.targets;
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0;
        var planned = 0;
        var skipped = 0;
        var undoOpen = false;
        var i;

        if (!dryRun && targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Duplicate Layer');
            undoOpen = true;
        }

        try {
            for (i = 0; i < targets.length; i++) {
                var comp = targets[i].comp;
                var layer = targets[i].layer;
                if (dryRun) {
                    planned++;
                    details.push({
                        compName: comp.name,
                        layerIndex: layer.index,
                        layerName: layer.name,
                        status: 'dry_run_planned',
                        action: 'duplicate'
                    });
                } else {
                    try {
                        var dup = layer.duplicate();
                        if (args && args.newName && targets.length === 1) {
                            dup.name = String(args.newName);
                        }
                        if (args && (args.startTime !== undefined || args.inPoint !== undefined || args.outPoint !== undefined) && typeof MM_AudioTools !== 'undefined') {
                            MM_AudioTools.applyTimingToLayer(dup, comp, args, true);
                        }
                        if (args && args.audioLevelsDb !== undefined && typeof MM_AudioTools !== 'undefined') {
                            var lp = MM_AudioTools.normalizeLevelsPair(args.audioLevelsDb);
                            MM_AudioTools.applyAudioLevelsAndFades(dup, lp, args);
                        }
                        changed++;
                        details.push({
                            compName: comp.name,
                            sourceLayerIndex: layer.index,
                            newLayerIndex: dup.index,
                            newLayerName: dup.name,
                            startTime: Number(dup.startTime),
                            inPoint: Number(dup.inPoint),
                            outPoint: Number(dup.outPoint),
                            status: 'duplicated'
                        });
                    } catch (e) {
                        skipped++;
                        warnings.push('Failed duplicating "' + layer.name + '": ' + e.toString());
                    }
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] Would duplicate ' + planned + ' layer(s).'
            : 'Duplicated ' + changed + ' layer(s), ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function runLayerMutationBatch(cmdId, args, label, mutatorFn) {
        var resolved = resolveTargetsOrSingle(args, 'selected_layers');
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var dryRun = Boolean(args && args.dryRun);
        var targets = resolved.targets;
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0;
        var planned = 0;
        var skipped = 0;
        var undoOpen = false;
        var i;

        if (!dryRun && targets.length > 0) {
            app.beginUndoGroup('MuseMotion: ' + label);
            undoOpen = true;
        }

        try {
            for (i = 0; i < targets.length; i++) {
                var comp = targets[i].comp;
                var layer = targets[i].layer;
                if (layer.locked) {
                    skipped++;
                    warnings.push('Layer "' + layer.name + '" in "' + comp.name + '" is locked and was skipped.');
                    details.push({
                        compName: comp.name,
                        layerIndex: layer.index,
                        layerName: layer.name,
                        status: 'skipped',
                        reason: 'locked'
                    });
                    continue;
                }
                try {
                    var res = mutatorFn(layer, comp, dryRun);
                    if (res && res.skip) {
                        skipped++;
                        if (res.warning) warnings.push(res.warning);
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'skipped',
                            reason: res.reason || 'skipped'
                        });
                    } else if (dryRun) {
                        planned++;
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'dry_run_planned',
                            before: res ? res.before : null,
                            after: res ? res.after : null
                        });
                    } else {
                        changed++;
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'changed',
                            before: res ? res.before : null,
                            after: res ? res.after : null
                        });
                    }
                } catch (e) {
                    skipped++;
                    warnings.push('Error on "' + layer.name + '" in "' + comp.name + '": ' + e.toString());
                    details.push({
                        compName: comp.name,
                        layerIndex: layer.index,
                        layerName: layer.name,
                        status: 'skipped',
                        reason: e.toString()
                    });
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] ' + label + ': ' + planned + ' layer(s) would change, ' + skipped + ' skipped.'
            : label + ': ' + changed + ' layer(s) updated, ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function renameLayer(cmdId, args) {
        if (!args || !args.newName) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'newName is required.');
        }
        var newName = String(args.newName);
        return runLayerMutationBatch(cmdId, args, 'Rename Layer', function (layer, comp, dryRun) {
            var prev = layer.name;
            if (!dryRun) {
                layer.name = newName;
            }
            return { before: prev, after: newName };
        });
    }

    function setLayerPosition(cmdId, args) {
        if (!args || !MM_JSON.isArray(args.position) || args.position.length < 2) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'position must be an array [x, y] or [x, y, z].');
        }
        return runLayerMutationBatch(cmdId, args, 'Set Layer Position', function (layer, comp, dryRun) {
            var prop = layer.property('ADBE Transform Group').property('ADBE Position');
            if (!prop) return { skip: true, reason: 'no_position_property' };
            var val = layer.threeDLayer && args.position.length >= 3
                ? [Number(args.position[0]), Number(args.position[1]), Number(args.position[2])]
                : [Number(args.position[0]), Number(args.position[1])];
            var prev = MM_Utils.safeValueSnapshot(prop.value);
            if (!dryRun) {
                var status = MM_Utils.setPropertyValueSafe(prop, val, args.atTime);
                if (status === 'has_keyframes') {
                    return { skip: true, reason: 'keyframed_without_atTime', warning: 'Position on "' + layer.name + '" has keyframes; provide atTime to set keyframe.' };
                }
            }
            return { before: prev, after: val };
        });
    }

    function setLayerScale(cmdId, args) {
        if (!args || !MM_JSON.isArray(args.scale) || args.scale.length < 2) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'scale must be an array [sx, sy] or [sx, sy, sz].');
        }
        return runLayerMutationBatch(cmdId, args, 'Set Layer Scale', function (layer, comp, dryRun) {
            var prop = layer.property('ADBE Transform Group').property('ADBE Scale');
            if (!prop) return { skip: true, reason: 'no_scale_property' };
            var val = layer.threeDLayer && args.scale.length >= 3
                ? [Number(args.scale[0]), Number(args.scale[1]), Number(args.scale[2])]
                : [Number(args.scale[0]), Number(args.scale[1])];
            var prev = MM_Utils.safeValueSnapshot(prop.value);
            if (!dryRun) {
                var status = MM_Utils.setPropertyValueSafe(prop, val, args.atTime);
                if (status === 'has_keyframes') {
                    return { skip: true, reason: 'keyframed_without_atTime', warning: 'Scale on "' + layer.name + '" has keyframes; provide atTime to set keyframe.' };
                }
            }
            return { before: prev, after: val };
        });
    }

    function setLayerRotation(cmdId, args) {
        if (!args || args.rotation === undefined || !isFinite(Number(args.rotation))) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'rotation must be a finite number (degrees).');
        }
        var rotVal = Number(args.rotation);
        return runLayerMutationBatch(cmdId, args, 'Set Layer Rotation', function (layer, comp, dryRun) {
            var prop = layer.property('ADBE Transform Group').property('ADBE Rotate Z');
            if (!prop) return { skip: true, reason: 'no_rotation_property' };
            var prev = MM_Utils.safeValueSnapshot(prop.value);
            if (!dryRun) {
                var status = MM_Utils.setPropertyValueSafe(prop, rotVal, args.atTime);
                if (status === 'has_keyframes') {
                    return { skip: true, reason: 'keyframed_without_atTime', warning: 'Rotation on "' + layer.name + '" has keyframes; provide atTime to set keyframe.' };
                }
            }
            return { before: prev, after: rotVal };
        });
    }

    function setLayerOpacity(cmdId, args) {
        if (!args || args.opacity === undefined || !isFinite(Number(args.opacity))) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'opacity must be a number between 0 and 100.');
        }
        var opVal = MM_Utils.clamp(Number(args.opacity), 0, 100);
        return runLayerMutationBatch(cmdId, args, 'Set Layer Opacity', function (layer, comp, dryRun) {
            var prop = layer.property('ADBE Transform Group').property('ADBE Opacity');
            if (!prop) return { skip: true, reason: 'no_opacity_property' };
            var prev = MM_Utils.safeValueSnapshot(prop.value);
            if (!dryRun) {
                var status = MM_Utils.setPropertyValueSafe(prop, opVal, args.atTime);
                if (status === 'has_keyframes') {
                    return { skip: true, reason: 'keyframed_without_atTime', warning: 'Opacity on "' + layer.name + '" has keyframes; provide atTime to set keyframe.' };
                }
            }
            return { before: prev, after: opVal };
        });
    }

    function setLayerVisibility(cmdId, args) {
        if (!args || typeof args.visible !== 'boolean') {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'visible must be a boolean.');
        }
        var vis = args.visible;
        return runLayerMutationBatch(cmdId, args, 'Set Layer Visibility (' + vis + ')', function (layer, comp, dryRun) {
            var prev = Boolean(layer.enabled);
            if (!dryRun) {
                layer.enabled = vis;
            }
            return { before: prev, after: vis };
        });
    }

    function precomposeLayers(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var dryRun = Boolean(args && args.dryRun);
        var name = (args && args.name) ? String(args.name) : 'MuseMotion Pre-comp';
        var moveAllAttributes = (args && args.moveAllAttributes !== undefined) ? Boolean(args.moveAllAttributes) : true;
        var indices = [];
        var i;

        if (args && MM_JSON.isArray(args.layerIndices) && args.layerIndices.length > 0) {
            for (i = 0; i < args.layerIndices.length; i++) {
                var idx = Number(args.layerIndices[i]);
                if (idx >= 1 && idx <= comp.numLayers) {
                    indices.push(idx);
                }
            }
        } else {
            var sel = comp.selectedLayers || [];
            for (i = 0; i < sel.length; i++) {
                indices.push(sel[i].index);
            }
        }

        if (indices.length === 0) {
            return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'No valid layers selected or specified for precompose.');
        }

        if (!moveAllAttributes && indices.length > 1) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'After Effects requires moveAllAttributes=true when precomposing multiple layers.');
        }

        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would precompose ' + indices.length + ' layer(s) into "' + name + '".', 0, 0, [], [{
                compName: comp.name,
                layerIndices: indices,
                precompName: name,
                moveAllAttributes: moveAllAttributes,
                status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var precomp;
        try {
            app.beginUndoGroup('MuseMotion: Precompose Layers');
            undoOpen = true;
            precomp = comp.layers.precompose(indices, name, moveAllAttributes);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed to precompose layers: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Precomposed ' + indices.length + ' layer(s) into "' + precomp.name + '".', 1, 0, [], [{
            parentComp: comp.name,
            precompId: precomp.id,
            precompName: precomp.name,
            layerCount: indices.length,
            status: 'precomposed'
        }], { precompId: precomp.id, precompName: precomp.name });
    }

    function reorderLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0) layer = comp.selectedLayers[0];
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer "' + layer.name + '" is locked.');

        var prevIndex = layer.index;
        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would reorder layer "' + layer.name + '".', 0, 0, [], [{
                compName: comp.name, layerName: layer.name, beforeIndex: prevIndex, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Reorder Layer');
            undoOpen = true;
            if (args.position === 'beginning') {
                layer.moveToBeginning();
            } else if (args.position === 'end') {
                layer.moveToEnd();
            } else if (args.beforeIndex !== undefined) {
                var bi = MM_Utils.clamp(Number(args.beforeIndex), 1, comp.numLayers);
                layer.moveBefore(comp.layer(bi));
            } else if (args.afterIndex !== undefined) {
                var ai = MM_Utils.clamp(Number(args.afterIndex), 1, comp.numLayers);
                layer.moveAfter(comp.layer(ai));
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed reordering layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }
        return MM_Utils.makeSuccess(cmdId, 'Moved layer "' + layer.name + '" from #' + prevIndex + ' to #' + layer.index + '.', 1, 0, [], [{
            compName: comp.name, layerName: layer.name, beforeIndex: prevIndex, afterIndex: layer.index, status: 'reordered'
        }]);
    }

    function setLayerSolo(cmdId, args) {
        if (!args || typeof args.solo !== 'boolean') return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'solo must be a boolean.');
        var val = args.solo;
        return runLayerMutationBatch(cmdId, args, 'Set Layer Solo', function (layer, comp, dryRun) {
            var prev = Boolean(layer.solo);
            if (!dryRun) layer.solo = val;
            return { before: prev, after: val };
        });
    }

    function setLayerShy(cmdId, args) {
        if (!args || typeof args.shy !== 'boolean') return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'shy must be a boolean.');
        var val = args.shy;
        return runLayerMutationBatch(cmdId, args, 'Set Layer Shy', function (layer, comp, dryRun) {
            var prev = Boolean(layer.shy);
            if (!dryRun) layer.shy = val;
            return { before: prev, after: val };
        });
    }

    function setLayerLock(cmdId, args) {
        if (!args || typeof args.locked !== 'boolean') return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'locked must be a boolean.');
        var resolved = resolveTargetsOrSingle(args, 'selected_layers');
        if (!resolved.ok) return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        var val = args.locked;
        var dryRun = Boolean(args.dryRun);
        var changed = 0, planned = 0;
        var details = [];
        var undoOpen = false;
        var i;
        if (!dryRun && resolved.targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Set Layer Lock');
            undoOpen = true;
        }
        try {
            for (i = 0; i < resolved.targets.length; i++) {
                var comp = resolved.targets[i].comp;
                var layer = resolved.targets[i].layer;
                var prev = Boolean(layer.locked);
                if (dryRun) {
                    planned++;
                    details.push({ compName: comp.name, layerIndex: layer.index, layerName: layer.name, before: prev, after: val, status: 'dry_run_planned' });
                } else {
                    layer.locked = val;
                    changed++;
                    details.push({ compName: comp.name, layerIndex: layer.index, layerName: layer.name, before: prev, after: val, status: 'changed' });
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }
        var msg = dryRun ? '[Dry Run] Would set lock=' + val + ' on ' + planned + ' layer(s).' : 'Updated lock=' + val + ' on ' + changed + ' layer(s).';
        return MM_Utils.makeSuccess(cmdId, msg, changed, 0, resolved.warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function deleteLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Cannot delete locked layer "' + layer.name + '".');

        var snapshot = { compName: comp.name, layerIndex: layer.index, layerName: layer.name };
        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would delete layer "' + layer.name + '" from "' + comp.name + '".', 0, 0, [], [{
                compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'dry_run_planned', action: 'delete'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Delete Layer');
            undoOpen = true;
            layer.remove();
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed deleting layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }
        return MM_Utils.makeSuccess(cmdId, 'Deleted layer "' + snapshot.layerName + '" from "' + comp.name + '".', 1, 0, [], [snapshot], snapshot);
    }

    return {
        create_text_layer: createTextLayer,
        create_solid_layer: createSolidLayer,
        create_shape_layer: createShapeLayer,
        duplicate_layer: duplicateLayer,
        rename_layer: renameLayer,
        reorder_layer: reorderLayer,
        set_layer_position: setLayerPosition,
        set_layer_scale: setLayerScale,
        set_layer_rotation: setLayerRotation,
        set_layer_opacity: setLayerOpacity,
        set_layer_visibility: setLayerVisibility,
        set_layer_solo: setLayerSolo,
        set_layer_shy: setLayerShy,
        set_layer_lock: setLayerLock,
        delete_layer: deleteLayer,
        precompose_layers: precomposeLayers
    };
})();
