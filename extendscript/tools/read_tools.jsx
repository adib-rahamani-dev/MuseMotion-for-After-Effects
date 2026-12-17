/*
 * MuseMotion Read Tools (ES3)
 * Tools:
 * - get_project_info
 * - list_compositions
 * - get_composition_info
 * - list_layers
 * - get_layer_info
 * - list_text_layers
 * - list_fonts_used
 * - get_selected_layers
 * - get_current_time
 * - capture_current_frame
 */

var MM_ReadTools = (function () {
    function getProjectInfo(cmdId) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        var compCount = 0;
        var folderCount = 0;
        var footageCount = 0;
        var i, item;
        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (item instanceof CompItem) compCount++;
            else if (item instanceof FolderItem) folderCount++;
            else if (item instanceof FootageItem) footageCount++;
        }
        var active = MM_Scopes.getActiveComp();
        var projFile = app.project.file ? app.project.file.fsName : null;
        var projName = app.project.file ? app.project.file.name : 'Untitled Project';
        var isDirty = false;
        try { isDirty = Boolean(app.project.dirty); } catch (e) {}

        var data = {
            name: projName,
            path: projFile,
            isSaved: projFile !== null,
            dirty: isDirty,
            bitsPerChannel: app.project.bitsPerChannel,
            numItems: app.project.numItems,
            compositionsCount: compCount,
            foldersCount: folderCount,
            footageCount: footageCount,
            activeComposition: active ? { id: active.id, name: active.name } : null,
            appVersion: app.version
        };
        return MM_Utils.makeSuccess(cmdId, 'Retrieved project info for "' + projName + '".', 0, 0, [], [], data);
    }

    function listCompositions(cmdId) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        var comps = MM_Scopes.getAllComps();
        var active = MM_Scopes.getActiveComp();
        var list = [];
        var i, c;
        for (i = 0; i < comps.length; i++) {
            c = comps[i];
            list.push({
                id: c.id,
                name: c.name,
                width: c.width,
                height: c.height,
                duration: c.duration,
                frameRate: c.frameRate,
                numLayers: c.numLayers,
                isActive: Boolean(active && active.id === c.id)
            });
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + list.length + ' composition(s).', 0, 0, [], list, { compositions: list });
    }

    function getCompositionInfo(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'COMP_NOT_FOUND', 'Target composition not found or no active composition.');
        }
        var data = {
            id: comp.id,
            name: comp.name,
            width: comp.width,
            height: comp.height,
            pixelAspect: comp.pixelAspect,
            duration: comp.duration,
            frameRate: comp.frameRate,
            numLayers: comp.numLayers,
            time: comp.time,
            workAreaStart: comp.workAreaStart,
            workAreaDuration: comp.workAreaDuration,
            displayStartTime: comp.displayStartTime,
            bgColor: MM_Utils.safeValueSnapshot(comp.bgColor)
        };
        return MM_Utils.makeSuccess(cmdId, 'Retrieved composition info for "' + comp.name + '".', 0, 0, [], [], data);
    }

    function serializeLayerSummary(comp, layer) {
        return {
            compId: comp.id,
            compName: comp.name,
            index: layer.index,
            name: layer.name,
            type: MM_Utils.getLayerTypeName(layer),
            enabled: Boolean(layer.enabled),
            locked: Boolean(layer.locked),
            shy: Boolean(layer.shy),
            solo: Boolean(layer.solo),
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            startTime: layer.startTime,
            selected: Boolean(layer.selected)
        };
    }

    function listLayers(cmdId, args) {
        var resolved = MM_Scopes.resolveTargets(args, { defaultScope: 'active_composition' });
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var layers = [];
        var i;
        for (i = 0; i < resolved.targets.length; i++) {
            layers.push(serializeLayerSummary(resolved.targets[i].comp, resolved.targets[i].layer));
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + layers.length + ' layer(s).', 0, 0, resolved.warnings, layers, { layers: layers });
    }

    function getLayerInfo(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'COMP_NOT_FOUND', 'Target composition not found or no active composition.');
        }
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) {
            return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found in composition "' + comp.name + '".');
        }
        var summary = serializeLayerSummary(comp, layer);
        var transformGroup = layer.property('ADBE Transform Group');
        var transform = {};
        if (transformGroup) {
            var posProp = transformGroup.property('ADBE Position');
            var scaleProp = transformGroup.property('ADBE Scale');
            var rotProp = transformGroup.property('ADBE Rotate Z');
            var opacityProp = transformGroup.property('ADBE Opacity');
            var anchorProp = transformGroup.property('ADBE Anchor Point');
            if (posProp) transform.position = MM_Utils.safeValueSnapshot(posProp.value);
            if (scaleProp) transform.scale = MM_Utils.safeValueSnapshot(scaleProp.value);
            if (rotProp) transform.rotation = MM_Utils.safeValueSnapshot(rotProp.value);
            if (opacityProp) transform.opacity = MM_Utils.safeValueSnapshot(opacityProp.value);
            if (anchorProp) transform.anchorPoint = MM_Utils.safeValueSnapshot(anchorProp.value);
        }
        summary.transform = transform;
        summary.threeDLayer = Boolean(layer.threeDLayer);
        summary.parentIndex = layer.parent ? layer.parent.index : null;

        // Effects summary
        var effects = [];
        var fxGroup = layer.property('ADBE Effect Parade');
        if (fxGroup) {
            var eIdx;
            for (eIdx = 1; eIdx <= fxGroup.numProperties; eIdx++) {
                var fx = fxGroup.property(eIdx);
                effects.push({
                    index: eIdx,
                    name: fx.name,
                    matchName: fx.matchName,
                    enabled: Boolean(fx.enabled)
                });
            }
        }
        summary.effects = effects;

        // Masks summary
        var masks = [];
        var maskGroup = layer.property('ADBE Mask Parade');
        if (maskGroup) {
            var mIdx;
            for (mIdx = 1; mIdx <= maskGroup.numProperties; mIdx++) {
                var mk = maskGroup.property(mIdx);
                masks.push({
                    index: mIdx,
                    name: mk.name,
                    inverted: Boolean(mk.inverted)
                });
            }
        }
        summary.masks = masks;

        // Text summary
        if (MM_Utils.isTextLayer(layer)) {
            try {
                var textProp = layer.property('ADBE Text Properties').property('ADBE Text Document');
                var td = textProp.value;
                summary.textDocument = {
                    text: td.text,
                    font: td.font,
                    fontSize: td.fontSize,
                    fillColor: td.applyFill ? MM_Utils.safeValueSnapshot(td.fillColor) : null,
                    tracking: td.tracking,
                    leading: td.leading
                };
            } catch (te) {}
        }

        return MM_Utils.makeSuccess(cmdId, 'Retrieved layer info for "' + layer.name + '".', 0, 0, [], [], summary);
    }

    function listTextLayers(cmdId, args) {
        var resolved = MM_Scopes.resolveTargets(args, { defaultScope: 'all_compositions', textOnly: true });
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var results = [];
        var warnings = resolved.warnings.slice(0);
        var i, target, layer, comp, textProp, td;
        for (i = 0; i < resolved.targets.length; i++) {
            target = resolved.targets[i];
            comp = target.comp;
            layer = target.layer;
            try {
                textProp = layer.property('ADBE Text Properties').property('ADBE Text Document');
                td = textProp.value;
                results.push({
                    compId: comp.id,
                    compName: comp.name,
                    layerIndex: layer.index,
                    layerName: layer.name,
                    locked: Boolean(layer.locked),
                    enabled: Boolean(layer.enabled),
                    text: td.text,
                    font: td.font,
                    fontSize: td.fontSize,
                    fillColor: td.applyFill ? MM_Utils.safeValueSnapshot(td.fillColor) : null,
                    tracking: td.tracking,
                    leading: td.leading
                });
            } catch (e) {
                warnings.push('Could not read TextDocument on "' + layer.name + '" in "' + comp.name + '": ' + e.toString());
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + results.length + ' text layer(s).', 0, 0, warnings, results, { textLayers: results });
    }

    function listFontsUsed(cmdId, args) {
        var resolved = MM_Scopes.resolveTargets(args, { defaultScope: 'all_compositions', textOnly: true });
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }
        var fontMap = {};
        var fontList = [];
        var warnings = resolved.warnings.slice(0);
        var i, target, textProp, td, fontName;
        for (i = 0; i < resolved.targets.length; i++) {
            target = resolved.targets[i];
            try {
                textProp = target.layer.property('ADBE Text Properties').property('ADBE Text Document');
                td = textProp.value;
                fontName = td.font || '(Unknown)';
                if (!fontMap[fontName]) {
                    fontMap[fontName] = {
                        font: fontName,
                        fontFamily: td.fontFamily || null,
                        fontStyle: td.fontStyle || null,
                        count: 0,
                        layers: []
                    };
                    fontList.push(fontMap[fontName]);
                }
                fontMap[fontName].count += 1;
                fontMap[fontName].layers.push({
                    compName: target.comp.name,
                    layerIndex: target.layer.index,
                    layerName: target.layer.name,
                    locked: Boolean(target.layer.locked)
                });
            } catch (e) {
                warnings.push('Failed reading font for "' + target.layer.name + '": ' + e.toString());
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + fontList.length + ' unique font(s) across ' + resolved.targets.length + ' text layer(s).', 0, 0, warnings, fontList, { fonts: fontList });
    }

    function getSelectedLayers(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var selected = comp.selectedLayers || [];
        var list = [];
        var i;
        for (i = 0; i < selected.length; i++) {
            list.push(serializeLayerSummary(comp, selected[i]));
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + list.length + ' selected layer(s) in "' + comp.name + '".', 0, 0, [], list, { layers: list, compName: comp.name });
    }

    function getCurrentTime(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var timecode = '';
        try {
            timecode = timeToCurrentFormat(comp.time, comp.frameRate);
        } catch (e) {
            timecode = String(comp.time);
        }
        var data = {
            compId: comp.id,
            compName: comp.name,
            time: comp.time,
            frame: Math.round(comp.time * comp.frameRate),
            frameRate: comp.frameRate,
            duration: comp.duration,
            timecode: timecode
        };
        return MM_Utils.makeSuccess(cmdId, 'Current time in "' + comp.name + '" is ' + timecode + ' (' + comp.time.toFixed(3) + 's).', 0, 0, [], [], data);
    }

    function captureCurrentFrame(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found for frame capture.');
        }
        if (typeof comp.saveFrameToPng !== 'function') {
            return MM_Utils.makeError(cmdId, 'FRAME_CAPTURE_FAILED', 'After Effects version does not support comp.saveFrameToPng.', 'comp.saveFrameToPng is not a function');
        }
        if (comp.width <= 0 || comp.height <= 0) {
            return MM_Utils.makeError(cmdId, 'FRAME_CAPTURE_FAILED', 'Composition dimensions are invalid for frame capture.');
        }

        var targetTime = (args && args.time !== undefined && args.time !== null) ? Number(args.time) : comp.time;
        if (targetTime < 0 || targetTime > comp.duration) {
            targetTime = MM_Utils.clamp(targetTime, 0, comp.duration);
        }

        var tempDir = Folder.temp;
        if (!tempDir || !tempDir.exists) {
            return MM_Utils.makeError(cmdId, 'FRAME_CAPTURE_FAILED', 'OS temporary folder is not accessible.');
        }
        var fileName = 'musemotion_frame_' + String(cmdId).replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + (new Date().getTime()) + '.png';
        var outFile = new File(tempDir.fsName + '/' + fileName);

        try {
            if (outFile.exists) {
                outFile.remove();
            }
            comp.saveFrameToPng(targetTime, outFile);
            // Poll briefly if AE writes asynchronously
            var attempts = 0;
            while ((!outFile.exists || outFile.length === 0) && attempts < 20) {
                $.sleep(100);
                attempts++;
            }
            if (!outFile.exists || outFile.length === 0) {
                return MM_Utils.makeError(
                    cmdId,
                    'FRAME_CAPTURE_FAILED',
                    'After Effects did not produce a non-empty PNG frame.',
                    'Target file missing or 0 bytes: ' + outFile.fsName
                );
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'FRAME_CAPTURE_FAILED', 'Failed to capture current frame: ' + e.toString(), e.toString());
        }

        var data = {
            compId: comp.id,
            compName: comp.name,
            time: targetTime,
            width: comp.width,
            height: comp.height,
            tempFilePath: outFile.fsName,
            fileSize: outFile.length,
            mimeType: 'image/png'
        };
        return MM_Utils.makeSuccess(cmdId, 'Captured frame from "' + comp.name + '" at ' + targetTime.toFixed(3) + 's.', 0, 0, [], [], data);
    }

    function openComposition(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'COMP_NOT_FOUND', 'Target composition not found.');
        }
        try {
            if (typeof comp.openInViewer === 'function') {
                comp.openInViewer();
            } else {
                app.project.activeItem = comp;
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed opening composition: ' + e.toString(), e.toString());
        }
        return MM_Utils.makeSuccess(cmdId, 'Opened composition "' + comp.name + '".', 0, 0, [], [], {
            id: comp.id,
            name: comp.name,
            duration: comp.duration,
            width: comp.width,
            height: comp.height
        });
    }

    function setCurrentTime(cmdId, args) {
        if (!args || args.time === undefined || !isFinite(Number(args.time))) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'time (seconds) is required.');
        }
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var prev = Number(comp.time);
        var next = MM_Utils.clamp(Number(args.time), 0, comp.duration);
        comp.time = next;
        return MM_Utils.makeSuccess(cmdId, 'Moved playhead in "' + comp.name + '" to ' + next.toFixed(3) + 's.', 0, 0, [], [], {
            compName: comp.name,
            before: prev,
            time: comp.time,
            frame: Math.round(comp.time * comp.frameRate)
        });
    }

    function setWorkArea(cmdId, args) {
        if (!args || args.start === undefined || args.duration === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'start and duration are required.');
        }
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var start = MM_Utils.clamp(Number(args.start), 0, Math.max(0, comp.duration - 0.01));
        var dur = MM_Utils.clamp(Number(args.duration), 0.01, comp.duration - start);
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would set work area on "' + comp.name + '" to ' + start.toFixed(2) + 's +' + dur.toFixed(2) + 's.', 0, 0, [], [{
                compName: comp.name, start: start, duration: dur, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }
        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Set Work Area');
            undoOpen = true;
            comp.workAreaStart = start;
            comp.workAreaDuration = dur;
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed setting work area: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }
        return MM_Utils.makeSuccess(cmdId, 'Set work area on "' + comp.name + '".', 1, 0, [], [], {
            compName: comp.name, workAreaStart: comp.workAreaStart, workAreaDuration: comp.workAreaDuration
        });
    }

    function addMarker(cmdId, args) {
        if (!args || !args.comment) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'comment is required.');
        }
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var targetLayer = (args.layerIndex !== undefined || args.layerName) ? MM_Scopes.findLayerInComp(comp, args) : null;
        if ((args.layerIndex !== undefined || args.layerName) && !targetLayer) {
            return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found for marker.');
        }
        var markerProp = targetLayer ? targetLayer.property('ADBE Marker') : comp.markerProperty;
        if (!markerProp) {
            return MM_Utils.makeError(cmdId, 'UNSUPPORTED_API', 'Marker property is unavailable on target.');
        }
        var t = (args.time !== undefined && args.time !== null) ? MM_Utils.clamp(Number(args.time), 0, comp.duration) : comp.time;
        var comment = String(args.comment);
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would add marker "' + comment + '" at ' + t.toFixed(2) + 's.', 0, 0, [], [{
                compName: comp.name, layerName: targetLayer ? targetLayer.name : null, time: t, comment: comment, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }
        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Add Marker');
            undoOpen = true;
            var mv = new MarkerValue(comment);
            if (args.duration !== undefined && isFinite(Number(args.duration))) {
                mv.duration = Number(args.duration);
            }
            markerProp.setValueAtTime(t, mv);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed adding marker: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }
        return MM_Utils.makeSuccess(cmdId, 'Added marker "' + comment + '" at ' + t.toFixed(2) + 's.', 1, 0, [], [], {
            compName: comp.name, layerName: targetLayer ? targetLayer.name : null, time: t, comment: comment
        });
    }

    function listMarkers(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var targetLayer = (args && (args.layerIndex !== undefined || args.layerName)) ? MM_Scopes.findLayerInComp(comp, args) : null;
        var markerProp = targetLayer ? targetLayer.property('ADBE Marker') : comp.markerProperty;
        var list = [];
        if (markerProp && markerProp.numKeys > 0) {
            var k;
            for (k = 1; k <= markerProp.numKeys; k++) {
                var val = markerProp.keyValue(k);
                list.push({
                    index: k,
                    time: Number(markerProp.keyTime(k)),
                    comment: val && val.comment ? String(val.comment) : '',
                    duration: val && val.duration ? Number(val.duration) : 0
                });
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + list.length + ' marker(s).', 0, 0, [], list, { markers: list });
    }

    return {
        get_project_info: getProjectInfo,
        list_compositions: listCompositions,
        get_composition_info: getCompositionInfo,
        open_composition: openComposition,
        list_layers: listLayers,
        get_layer_info: getLayerInfo,
        list_text_layers: listTextLayers,
        list_fonts_used: listFontsUsed,
        get_selected_layers: getSelectedLayers,
        get_current_time: getCurrentTime,
        set_current_time: setCurrentTime,
        set_work_area: setWorkArea,
        add_marker: addMarker,
        list_markers: listMarkers,
        capture_current_frame: captureCurrentFrame
    };
})();
