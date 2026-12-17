/*
 * MuseMotion Effects, Expressions & Keyframes Tools (ES3)
 * Tools:
 * - add_effect
 * - set_effect_property
 * - add_expression
 * - remove_expression
 * - add_keyframe
 * - set_keyframe_value
 * - apply_easy_ease
 */

var MM_EffectTools = (function () {
    function resolveTargetLayers(args) {
        if (args && (args.layerIndex !== undefined || args.layerName) && !args.scope) {
            var comp = MM_Scopes.findComp(args);
            if (!comp) {
                return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active or specified composition found.' };
            }
            var layer = MM_Scopes.findLayerInComp(comp, args);
            if (!layer) {
                return { ok: false, code: 'LAYER_NOT_FOUND', message: 'Target layer not found in "' + comp.name + '".' };
            }
            return { ok: true, targets: [{ comp: comp, layer: layer }], warnings: [] };
        }
        return MM_Scopes.resolveTargets(args, { defaultScope: 'selected_layers' });
    }

    function addEffect(cmdId, args) {
        if (!args || !args.effectName) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'effectName (AE display name or matchName, e.g. "ADBE Gaussian Blur 2") is required.');
        }
        var resolved = resolveTargetLayers(args);
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var dryRun = Boolean(args && args.dryRun);
        var effectName = String(args.effectName);
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0;
        var planned = 0;
        var skipped = 0;
        var undoOpen = false;
        var i;

        if (!dryRun && resolved.targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Add Effect (' + effectName + ')');
            undoOpen = true;
        }

        try {
            for (i = 0; i < resolved.targets.length; i++) {
                var comp = resolved.targets[i].comp;
                var layer = resolved.targets[i].layer;
                if (layer.locked) {
                    skipped++;
                    warnings.push('Layer "' + layer.name + '" in "' + comp.name + '" is locked and was skipped.');
                    details.push({ compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'skipped', reason: 'locked' });
                    continue;
                }
                var fxGroup = layer.property('ADBE Effect Parade');
                if (!fxGroup || !fxGroup.canAddProperty(effectName)) {
                    skipped++;
                    warnings.push('Effect "' + effectName + '" cannot be added to "' + layer.name + '" (invalid matchName or unsupported layer type).');
                    details.push({ compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'skipped', reason: 'cannot_add_effect' });
                    continue;
                }
                if (dryRun) {
                    planned++;
                    details.push({ compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'dry_run_planned', effectName: effectName });
                } else {
                    try {
                        var added = fxGroup.addProperty(effectName);
                        changed++;
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'changed',
                            effectIndex: added.propertyIndex,
                            effectName: added.name,
                            matchName: added.matchName
                        });
                    } catch (e) {
                        skipped++;
                        warnings.push('Error adding effect to "' + layer.name + '": ' + e.toString());
                    }
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] Would add "' + effectName + '" to ' + planned + ' layer(s), ' + skipped + ' skipped.'
            : 'Added "' + effectName + '" to ' + changed + ' layer(s), ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function setEffectProperty(cmdId, args) {
        if (!args || !args.effectName || !args.propertyName || args.value === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'effectName, propertyName, and value are required.');
        }
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) {
            return MM_Utils.makeSuccess(cmdId, 'Layer "' + layer.name + '" is locked and was skipped.', 0, 1, ['Layer "' + layer.name + '" is locked.'], [{
                compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'skipped', reason: 'locked'
            }]);
        }

        var fxGroup = layer.property('ADBE Effect Parade');
        var fx = fxGroup ? fxGroup.property(String(args.effectName)) : null;
        if (!fx && fxGroup) {
            var k;
            for (k = 1; k <= fxGroup.numProperties; k++) {
                var candidate = fxGroup.property(k);
                if (MM_Utils.toLower(candidate.name) === MM_Utils.toLower(args.effectName) || MM_Utils.toLower(candidate.matchName) === MM_Utils.toLower(args.effectName)) {
                    fx = candidate;
                    break;
                }
            }
        }
        if (!fx) {
            return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'Effect "' + args.effectName + '" not found on "' + layer.name + '".');
        }

        var prop = MM_Utils.findPropertyByPath(fx, String(args.propertyName));
        if (!prop) {
            return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Property "' + args.propertyName + '" not found on effect "' + fx.name + '".');
        }

        var dryRun = Boolean(args.dryRun);
        var beforeVal = MM_Utils.safeValueSnapshot(prop.value);
        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would update "' + fx.name + '.' + prop.name + '" on "' + layer.name + '".', 0, 0, [], [{
                compName: comp.name, layerName: layer.name, effectName: fx.name, propertyName: prop.name, before: beforeVal, after: args.value, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Set Effect Property');
            undoOpen = true;
            var status = MM_Utils.setPropertyValueSafe(prop, args.value, args.atTime);
            if (status === 'has_keyframes') {
                return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Property has keyframes; specify atTime to update at a specific time.');
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed setting effect property: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Updated "' + fx.name + '.' + prop.name + '" on "' + layer.name + '".', 1, 0, [], [{
            compName: comp.name, layerName: layer.name, effectName: fx.name, propertyName: prop.name, before: beforeVal, after: args.value, status: 'changed'
        }]);
    }

    function addExpression(cmdId, args) {
        if (!args || !args.propertyPath || args.expression === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath and expression are required.');
        }
        var resolved = resolveTargetLayers(args);
        if (!resolved.ok) return MM_Utils.makeError(cmdId, resolved.code, resolved.message);

        var dryRun = Boolean(args && args.dryRun);
        var propPath = String(args.propertyPath);
        var expr = String(args.expression);
        if (/\b(eval|Function|callSystem|executeCommand|evalFile)\b/i.test(expr) || /\bnew\s+(File|Folder|Socket)\b/.test(expr)) {
            return MM_Utils.makeError(cmdId, 'UNSAFE_EXPRESSION', 'Expression blocked by ExtendScript safety policy.');
        }
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0, planned = 0, skipped = 0;
        var undoOpen = false;
        var i;

        if (!dryRun && resolved.targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Add Expression');
            undoOpen = true;
        }

        try {
            for (i = 0; i < resolved.targets.length; i++) {
                var comp = resolved.targets[i].comp;
                var layer = resolved.targets[i].layer;
                if (layer.locked) {
                    skipped++;
                    warnings.push('Layer "' + layer.name + '" is locked and was skipped.');
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'locked' });
                    continue;
                }
                var prop = MM_Utils.findPropertyByPath(layer, propPath);
                if (!prop) {
                    skipped++;
                    warnings.push('Property "' + propPath + '" not found on "' + layer.name + '".');
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'property_not_found' });
                    continue;
                }
                if (!prop.canSetExpression) {
                    skipped++;
                    warnings.push('Property "' + propPath + '" on "' + layer.name + '" does not support expressions.');
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'expression_not_supported' });
                    continue;
                }
                if (dryRun) {
                    planned++;
                    details.push({ compName: comp.name, layerName: layer.name, property: prop.name, status: 'dry_run_planned', before: prop.expression, after: expr });
                } else {
                    var prev = prop.expression;
                    prop.expression = expr;
                    prop.expressionEnabled = true;
                    changed++;
                    details.push({ compName: comp.name, layerName: layer.name, property: prop.name, status: 'changed', before: prev, after: expr });
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] Would set expression on ' + planned + ' layer(s), ' + skipped + ' skipped.'
            : 'Applied expression on ' + changed + ' layer(s), ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function removeExpression(cmdId, args) {
        if (!args || !args.propertyPath) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath is required.');
        }
        var resolved = resolveTargetLayers(args);
        if (!resolved.ok) return MM_Utils.makeError(cmdId, resolved.code, resolved.message);

        var dryRun = Boolean(args && args.dryRun);
        var propPath = String(args.propertyPath);
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0, planned = 0, skipped = 0;
        var undoOpen = false;
        var i;

        if (!dryRun && resolved.targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Remove Expression');
            undoOpen = true;
        }

        try {
            for (i = 0; i < resolved.targets.length; i++) {
                var comp = resolved.targets[i].comp;
                var layer = resolved.targets[i].layer;
                if (layer.locked) {
                    skipped++;
                    warnings.push('Layer "' + layer.name + '" is locked and was skipped.');
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'locked' });
                    continue;
                }
                var prop = MM_Utils.findPropertyByPath(layer, propPath);
                if (!prop || !prop.canSetExpression) {
                    skipped++;
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'property_not_found_or_no_expr' });
                    continue;
                }
                if (!prop.expression) {
                    skipped++;
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'no_expression_present' });
                    continue;
                }
                if (dryRun) {
                    planned++;
                    details.push({ compName: comp.name, layerName: layer.name, property: prop.name, status: 'dry_run_planned', before: prop.expression, after: '' });
                } else {
                    var prev = prop.expression;
                    prop.expression = '';
                    prop.expressionEnabled = false;
                    changed++;
                    details.push({ compName: comp.name, layerName: layer.name, property: prop.name, status: 'changed', before: prev, after: '' });
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] Would remove expression from ' + planned + ' layer(s), ' + skipped + ' skipped.'
            : 'Removed expression from ' + changed + ' layer(s), ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function resolveSingleProp(args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active or specified composition found.' };
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return { ok: false, code: 'LAYER_NOT_FOUND', message: 'Target layer not found.' };
        if (layer.locked) return { ok: false, code: 'LAYER_LOCKED', message: 'Layer "' + layer.name + '" is locked.' };
        var prop = MM_Utils.findPropertyByPath(layer, String(args.propertyPath));
        if (!prop) return { ok: false, code: 'PROPERTY_NOT_FOUND', message: 'Property "' + args.propertyPath + '" not found on "' + layer.name + '".' };
        return { ok: true, comp: comp, layer: layer, prop: prop };
    }

    function addKeyframe(cmdId, args) {
        if (!args || !args.propertyPath || args.value === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath and value are required.');
        }
        var target = resolveSingleProp(args);
        if (!target.ok) {
            if (target.code === 'LAYER_LOCKED') {
                return MM_Utils.makeSuccess(cmdId, target.message, 0, 1, [target.message], [{ status: 'skipped', reason: 'locked' }]);
            }
            return MM_Utils.makeError(cmdId, target.code, target.message);
        }
        if (!target.prop.canVaryOverTime) {
            return MM_Utils.makeError(cmdId, 'PROPERTY_READ_ONLY', 'Property "' + target.prop.name + '" cannot be keyframed.');
        }

        var time = (args.time !== undefined && args.time !== null) ? Number(args.time) : target.comp.time;
        var dryRun = Boolean(args.dryRun);
        if (dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would add keyframe at ' + time.toFixed(3) + 's on "' + target.layer.name + '.' + target.prop.name + '".', 0, 0, [], [{
                compName: target.comp.name, layerName: target.layer.name, property: target.prop.name, time: time, value: args.value, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var keyIndex;
        try {
            app.beginUndoGroup('MuseMotion: Add Keyframe');
            undoOpen = true;
            target.prop.setValueAtTime(time, args.value);
            keyIndex = target.prop.nearestKeyIndex(time);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed adding keyframe: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Added keyframe #' + keyIndex + ' at ' + time.toFixed(3) + 's on "' + target.layer.name + '.' + target.prop.name + '".', 1, 0, [], [{
            compName: target.comp.name, layerName: target.layer.name, property: target.prop.name, keyIndex: keyIndex, time: time, value: args.value, status: 'changed'
        }], { keyIndex: keyIndex, time: time });
    }

    function setKeyframeValue(cmdId, args) {
        if (!args || !args.propertyPath || args.value === undefined || (args.keyIndex === undefined && args.time === undefined)) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath, value, and keyIndex (or time) are required.');
        }
        var target = resolveSingleProp(args);
        if (!target.ok) {
            if (target.code === 'LAYER_LOCKED') {
                return MM_Utils.makeSuccess(cmdId, target.message, 0, 1, [target.message], [{ status: 'skipped', reason: 'locked' }]);
            }
            return MM_Utils.makeError(cmdId, target.code, target.message);
        }
        var prop = target.prop;
        if (prop.numKeys === 0) {
            return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'Property "' + prop.name + '" has no keyframes.');
        }
        var kIdx = args.keyIndex !== undefined ? Number(args.keyIndex) : prop.nearestKeyIndex(Number(args.time));
        if (kIdx < 1 || kIdx > prop.numKeys) {
            return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'Keyframe index ' + kIdx + ' out of range (1..' + prop.numKeys + ').');
        }
        var prev = MM_Utils.safeValueSnapshot(prop.keyValue(kIdx));
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would update keyframe #' + kIdx + ' on "' + target.layer.name + '.' + prop.name + '".', 0, 0, [], [{
                compName: target.comp.name, layerName: target.layer.name, property: prop.name, keyIndex: kIdx, before: prev, after: args.value, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Set Keyframe Value');
            undoOpen = true;
            prop.setValueAtKey(kIdx, args.value);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed updating keyframe: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Updated keyframe #' + kIdx + ' on "' + target.layer.name + '.' + prop.name + '".', 1, 0, [], [{
            compName: target.comp.name, layerName: target.layer.name, property: prop.name, keyIndex: kIdx, before: prev, after: args.value, status: 'changed'
        }]);
    }

    function applyEasyEase(cmdId, args) {
        if (!args || !args.propertyPath) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath is required.');
        }
        var target = resolveSingleProp(args);
        if (!target.ok) {
            if (target.code === 'LAYER_LOCKED') {
                return MM_Utils.makeSuccess(cmdId, target.message, 0, 1, [target.message], [{ status: 'skipped', reason: 'locked' }]);
            }
            return MM_Utils.makeError(cmdId, target.code, target.message);
        }
        var prop = target.prop;
        var propsToEase = [];
        if (prop.isSeparationLeader && prop.dimensionsSeparated) {
            var parentGrp = prop.parentProperty;
            var sepNames = ['X Position', 'Y Position', 'Z Position'];
            var s;
            for (s = 0; s < sepNames.length; s++) {
                try {
                    var sepProp = parentGrp.property(sepNames[s]);
                    if (sepProp && sepProp.numKeys > 0) {
                        propsToEase.push(sepProp);
                    }
                } catch (_eSep) {}
            }
            if (propsToEase.length === 0) {
                return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'Separated Position dimensions have no keyframes to ease.');
            }
        } else {
            if (prop.numKeys === 0) {
                return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'Property "' + prop.name + '" has no keyframes to ease.');
            }
            propsToEase.push(prop);
        }

        var influence = (args.influence !== undefined && isFinite(Number(args.influence)))
            ? MM_Utils.clamp(Number(args.influence), 0.1, 100)
            : 33.33;

        var totalKeysPlanned = 0;
        var pIdx;
        for (pIdx = 0; pIdx < propsToEase.length; pIdx++) {
            var curProp = propsToEase[pIdx];
            if (MM_JSON.isArray(args.keyIndices) && args.keyIndices.length > 0) {
                for (i = 0; i < args.keyIndices.length; i++) {
                    var idx = Number(args.keyIndices[i]);
                    if (idx >= 1 && idx <= curProp.numKeys) totalKeysPlanned++;
                }
            } else {
                totalKeysPlanned += curProp.numKeys;
            }
        }

        if (totalKeysPlanned === 0) {
            return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'No valid keyframe indices specified.');
        }

        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would apply Easy Ease (' + influence + '%) to ' + totalKeysPlanned + ' keyframe(s).', 0, 0, [], [{
                compName: target.comp.name, layerName: target.layer.name, property: prop.name, keyCount: totalKeysPlanned, influence: influence, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: totalKeysPlanned });
        }

        var undoOpen = false;
        var changed = 0;
        try {
            app.beginUndoGroup('MuseMotion: Apply Easy Ease');
            undoOpen = true;
            for (pIdx = 0; pIdx < propsToEase.length; pIdx++) {
                var ep = propsToEase[pIdx];
                var dims = MM_Utils.countDimensionsForEase(ep);
                var easeObj = new KeyframeEase(0, influence);
                var easeArr = [];
                for (i = 0; i < dims; i++) {
                    easeArr.push(easeObj);
                }
                var kList = [];
                if (MM_JSON.isArray(args.keyIndices) && args.keyIndices.length > 0) {
                    for (i = 0; i < args.keyIndices.length; i++) {
                        var ki = Number(args.keyIndices[i]);
                        if (ki >= 1 && ki <= ep.numKeys) kList.push(ki);
                    }
                } else {
                    for (i = 1; i <= ep.numKeys; i++) kList.push(i);
                }
                for (i = 0; i < kList.length; i++) {
                    var kIdx = kList[i];
                    ep.setInterpolationTypeAtKey(kIdx, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                    ep.setTemporalEaseAtKey(kIdx, easeArr, easeArr);
                    changed++;
                }
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed applying Easy Ease: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Applied Easy Ease (' + influence + '%) to ' + changed + ' keyframe(s) on "' + target.layer.name + '.' + prop.name + '".', changed, 0, [], [{
            compName: target.comp.name, layerName: target.layer.name, property: prop.name, keyCount: changed, influence: influence, status: 'changed'
        }]);
    }

    function listInstalledEffects(cmdId, args) {
        if (!app.effects) {
            return MM_Utils.makeError(cmdId, 'UNSUPPORTED_API', 'app.effects is not available in this After Effects version.');
        }
        var search = (args && args.search) ? MM_Utils.toLower(String(args.search)) : '';
        var categoryFilter = (args && args.category) ? MM_Utils.toLower(String(args.category)) : '';
        var limit = (args && args.limit && isFinite(Number(args.limit))) ? Math.min(Number(args.limit), 500) : 150;

        var matched = [];
        var categoriesMap = {};
        var categories = [];
        var i, fx, dName, mName, cat;

        for (i = 0; i < app.effects.length; i++) {
            fx = app.effects[i];
            dName = fx.displayName || '';
            mName = fx.matchName || '';
            cat = fx.category || 'Uncategorized';
            if (!categoriesMap[cat]) {
                categoriesMap[cat] = true;
                categories.push(cat);
            }
            if (categoryFilter && MM_Utils.toLower(cat).indexOf(categoryFilter) === -1) {
                continue;
            }
            if (search && MM_Utils.toLower(dName).indexOf(search) === -1 && MM_Utils.toLower(mName).indexOf(search) === -1) {
                continue;
            }
            if (matched.length < limit) {
                matched.push({
                    displayName: dName,
                    matchName: mName,
                    category: cat
                });
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            'Found ' + matched.length + ' matching installed effect(s) (total installed: ' + app.effects.length + ').',
            0,
            0,
            [],
            matched,
            { totalInstalled: app.effects.length, returned: matched.length, categories: categories, effects: matched }
        );
    }

    function serializeEffectParams(fxGroup) {
        var params = [];
        var i, p, val;
        for (i = 1; i <= fxGroup.numProperties; i++) {
            p = fxGroup.property(i);
            if (!p) continue;
            val = null;
            try {
                if (p.propertyType === PropertyType.PROPERTY) {
                    val = MM_Utils.safeValueSnapshot(p.value);
                }
            } catch (_e) {}
            params.push({
                index: i,
                name: p.name,
                matchName: p.matchName,
                canVaryOverTime: Boolean(p.canVaryOverTime),
                canSetExpression: Boolean(p.canSetExpression),
                numKeys: p.numKeys || 0,
                value: val
            });
        }
        return params;
    }

    function inspectEffectParameters(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }

        if (args && args.probeEffectName) {
            var probeName = String(args.probeEffectName);
            var tempSolid = null;
            var probedParams = [];
            var fxMeta = null;
            try {
                app.beginUndoGroup('MuseMotion: Probe Effect (Temp)');
                tempSolid = comp.layers.addSolid([0, 0, 0], '__MM_PROBE__', 16, 16, 1, 1);
                var fxParade = tempSolid.property('ADBE Effect Parade');
                if (!fxParade || !fxParade.canAddProperty(probeName)) {
                    tempSolid.remove();
                    app.endUndoGroup();
                    return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'Effect "' + probeName + '" cannot be added or is not installed.');
                }
                var addedFx = fxParade.addProperty(probeName);
                fxMeta = { name: addedFx.name, matchName: addedFx.matchName };
                probedParams = serializeEffectParams(addedFx);
                tempSolid.remove();
                app.endUndoGroup();
            } catch (e) {
                try { if (tempSolid) tempSolid.remove(); } catch (_re) {}
                try { app.endUndoGroup(); } catch (_ue) {}
                return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed probing effect "' + probeName + '": ' + e.toString(), e.toString());
            }
            return MM_Utils.makeSuccess(
                cmdId,
                'Inspected ' + probedParams.length + ' parameter(s) of "' + fxMeta.name + '".',
                0,
                0,
                [],
                probedParams,
                { effect: fxMeta, parameters: probedParams }
            );
        }

        if (!args || !args.effectName) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Provide either effectName (on a layer) or probeEffectName.');
        }
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        var parade = layer.property('ADBE Effect Parade');
        var fx = parade ? parade.property(String(args.effectName)) : null;
        if (!fx) {
            return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'Effect "' + args.effectName + '" not found on "' + layer.name + '".');
        }
        var params = serializeEffectParams(fx);
        return MM_Utils.makeSuccess(
            cmdId,
            'Inspected ' + params.length + ' parameter(s) on "' + fx.name + '".',
            0,
            0,
            [],
            params,
            { effect: { name: fx.name, matchName: fx.matchName }, parameters: params }
        );
    }

    function applyEffectChain(cmdId, args) {
        if (!args || !MM_JSON.isArray(args.effects) || args.effects.length === 0) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'effects array is required.');
        }
        var resolved = resolveTargetLayers(args);
        if (!resolved.ok) return MM_Utils.makeError(cmdId, resolved.code, resolved.message);

        var dryRun = Boolean(args.dryRun);
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0, planned = 0, skipped = 0;
        var undoOpen = false;
        var i, j, k;

        if (!dryRun && resolved.targets.length > 0) {
            app.beginUndoGroup('MuseMotion: Apply Effect Chain');
            undoOpen = true;
        }

        try {
            for (i = 0; i < resolved.targets.length; i++) {
                var comp = resolved.targets[i].comp;
                var layer = resolved.targets[i].layer;
                if (layer.locked) {
                    skipped++;
                    warnings.push('Layer "' + layer.name + '" is locked and was skipped.');
                    details.push({ compName: comp.name, layerName: layer.name, status: 'skipped', reason: 'locked' });
                    continue;
                }
                if (dryRun) {
                    planned++;
                    details.push({ compName: comp.name, layerName: layer.name, effectsCount: args.effects.length, status: 'dry_run_planned' });
                    continue;
                }
                var fxParade = layer.property('ADBE Effect Parade');
                var appliedList = [];
                for (j = 0; j < args.effects.length; j++) {
                    var item = args.effects[j];
                    var fxName = item && item.effectName ? String(item.effectName) : '';
                    if (!fxName || !fxParade || !fxParade.canAddProperty(fxName)) {
                        warnings.push('Cannot add effect "' + fxName + '" to "' + layer.name + '".');
                        continue;
                    }
                    var added = fxParade.addProperty(fxName);
                    if (item.properties && typeof item.properties === 'object') {
                        for (k in item.properties) {
                            if (item.properties.hasOwnProperty(k)) {
                                var prop = MM_Utils.findPropertyByPath(added, k);
                                if (prop) {
                                    try { prop.setValue(item.properties[k]); } catch (_pe) {}
                                }
                            }
                        }
                    }
                    appliedList.push(added.name);
                }
                if (appliedList.length > 0) {
                    changed++;
                    details.push({ compName: comp.name, layerName: layer.name, appliedEffects: appliedList, status: 'changed' });
                } else {
                    skipped++;
                }
            }
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var msg = dryRun
            ? '[Dry Run] Would apply ' + args.effects.length + ' effect(s) to ' + planned + ' layer(s).'
            : 'Applied effect chain to ' + changed + ' layer(s), ' + skipped + ' skipped.';
        return MM_Utils.makeSuccess(cmdId, msg, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: planned } : undefined);
    }

    function applyExpressionTemplate(cmdId, args) {
        if (!args || !args.propertyPath || !args.template) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'propertyPath and template are required.');
        }
        var tpl = String(args.template);
        var expr = '';
        if (tpl === 'wiggle') {
            var freq = (args.frequency !== undefined && isFinite(Number(args.frequency))) ? Number(args.frequency) : 2;
            var amp = (args.amplitude !== undefined && isFinite(Number(args.amplitude))) ? Number(args.amplitude) : 15;
            expr = 'wiggle(' + freq + ', ' + amp + ');';
        } else if (tpl === 'loop_out') {
            var lType = args.loopType ? String(args.loopType) : 'cycle';
            expr = 'loopOut("' + lType + '");';
        } else if (tpl === 'posterize_time') {
            var fps = (args.fps !== undefined && isFinite(Number(args.fps))) ? Number(args.fps) : 12;
            expr = 'posterizeTime(' + fps + '); value;';
        } else if (tpl === 'smooth_bounce') {
            var bFreq = (args.frequency !== undefined && isFinite(Number(args.frequency))) ? Number(args.frequency) : 2.5;
            var bAmp = (args.amplitude !== undefined && isFinite(Number(args.amplitude))) ? Number(args.amplitude) : 0.08;
            expr = 'var n = 0; if (numKeys > 0) { n = nearestKey(time).index; if (key(n).time > time) n--; } if (n === 0) { value; } else { var t = time - key(n).time; value + velocityAtTime(key(n).time - thisComp.frameDuration/10) * ' + bAmp + ' * Math.sin(' + bFreq + ' * t * 2 * Math.PI) / Math.exp(4 * t); }';
        } else if (tpl === 'inertia_overshoot') {
            var iFreq = (args.frequency !== undefined && isFinite(Number(args.frequency))) ? Number(args.frequency) : 3;
            expr = 'var amp = 0.05; var freq = ' + iFreq + '; var decay = 5.0; var n = 0; if (numKeys > 0) { n = nearestKey(time).index; if (key(n).time > time) n--; } if (n > 0 && t < 1) { var t = time - key(n).time; var v = velocityAtTime(key(n).time - thisComp.frameDuration/10); value + v * amp * Math.sin(freq * t * 2 * Math.PI) / Math.exp(decay * t); } else { value; }';
        } else {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Unsupported expression template: ' + tpl);
        }
        var delegated = {};
        var k;
        for (k in args) {
            if (args.hasOwnProperty(k)) delegated[k] = args[k];
        }
        delegated.expression = expr;
        return addExpression(cmdId, delegated);
    }

    return {
        add_effect: addEffect,
        set_effect_property: setEffectProperty,
        apply_expression_template: applyExpressionTemplate,
        add_expression: addExpression,
        remove_expression: removeExpression,
        add_keyframe: addKeyframe,
        set_keyframe_value: setKeyframeValue,
        apply_easy_ease: applyEasyEase,
        list_installed_effects: listInstalledEffects,
        inspect_effect_parameters: inspectEffectParameters,
        apply_effect_chain: applyEffectChain
    };
})();
