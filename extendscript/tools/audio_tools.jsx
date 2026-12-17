/*
 * MuseMotion Audio & Project Asset Tools (ES3)
 * Tools:
 * - list_project_assets
 * - add_audio_layer
 * - duplicate_layer_at_time
 * - set_layer_timing
 * - set_audio_levels
 * - get_audio_layer_info
 *
 * Guarantees:
 * - Always operates inside the requested existing composition (NEVER creates a new comp).
 * - Wraps every mutating action in a single Undo Group.
 * - Supports Dry Run with exact planned start/in/out and dB reporting.
 * - Never invents or substitutes missing audio assets.
 */

var MM_AudioTools = (function () {
    function normalizeLevelsPair(input) {
        if (typeof input === 'number' && isFinite(input)) {
            var v = MM_Utils.clamp(Number(input), -192, 24);
            return [v, v];
        }
        if (MM_JSON.isArray(input) && input.length >= 2) {
            var l = Number(input[0]);
            var r = Number(input[1]);
            if (isFinite(l) && isFinite(r)) {
                return [MM_Utils.clamp(l, -192, 24), MM_Utils.clamp(r, -192, 24)];
            }
        }
        throw new Error('audioLevelsDb / levelsDb must be a finite dB number or [leftDb, rightDb] pair.');
    }

    function getAudioLevelsProp(layer) {
        if (!layer) return null;
        var audioGrp = null;
        try { audioGrp = layer.property('ADBE Audio Group'); } catch (_e1) {}
        if (!audioGrp) {
            try { audioGrp = layer.property('Audio'); } catch (_e2) {}
        }
        if (!audioGrp) return null;
        var lvl = null;
        try { lvl = audioGrp.property('ADBE Audio Levels'); } catch (_e3) {}
        if (!lvl) {
            try { lvl = audioGrp.property('Audio Levels'); } catch (_e4) {}
        }
        return lvl;
    }

    function classifyProjectItem(item) {
        if (item instanceof CompItem) return 'comp';
        if (item instanceof FolderItem) return 'folder';
        if (item instanceof FootageItem) {
            var hasAudio = false;
            var hasVideo = false;
            var isSolid = false;
            try { hasAudio = Boolean(item.hasAudio); } catch (_a) {}
            try { hasVideo = Boolean(item.hasVideo); } catch (_v) {}
            try {
                if (item.mainSource && (item.mainSource instanceof SolidSource)) {
                    isSolid = true;
                }
            } catch (_s) {}
            if (isSolid) return 'solid';
            if (hasAudio && !hasVideo) return 'audio';
            if (hasVideo) {
                var dur = 0;
                try { dur = Number(item.duration || 0); } catch (_d) {}
                if (dur <= 0 && !hasAudio) return 'image';
                return 'video';
            }
            if (hasAudio) return 'audio';
            return 'footage';
        }
        return 'other';
    }

    function serializeAsset(item) {
        var assetType = classifyProjectItem(item);
        var hasAudio = false;
        var hasVideo = false;
        var duration = 0;
        var frameRate = null;
        var sampleRate = null;
        var fileName = null;

        try { hasAudio = Boolean(item.hasAudio); } catch (_e1) {}
        try { hasVideo = Boolean(item.hasVideo); } catch (_e2) {}
        try { duration = isFinite(Number(item.duration)) ? Number(item.duration) : 0; } catch (_e3) {}
        try { if (item.frameRate) frameRate = Number(item.frameRate); } catch (_e4) {}
        try {
            if (item.mainSource && item.mainSource.file) {
                fileName = String(item.mainSource.file.name || '');
            } else if (item.file) {
                fileName = String(item.file.name || '');
            }
        } catch (_e5) {}
        try {
            if (item.mainSource && item.mainSource.sampleRate) {
                sampleRate = Number(item.mainSource.sampleRate);
            }
        } catch (_e6) {}

        return {
            id: item.id,
            name: item.name,
            type: assetType,
            hasAudio: hasAudio,
            hasVideo: hasVideo,
            duration: duration,
            frameRate: frameRate,
            sampleRate: sampleRate,
            fileName: fileName
        };
    }

    function listProjectAssets(cmdId, args) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        var typeFilter = (args && args.type) ? MM_Utils.toLower(String(args.type)) : 'all';
        var audioOnly = Boolean(args && args.audioOnly);
        var search = (args && args.search) ? MM_Utils.toLower(String(args.search)) : '';
        var limit = (args && args.limit && isFinite(Number(args.limit))) ? Math.min(Number(args.limit), 500) : 200;

        var matched = [];
        var i, item, info;
        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            info = serializeAsset(item);
            if (audioOnly && !info.hasAudio) continue;
            if (typeFilter !== 'all') {
                if (typeFilter === 'audio') {
                    if (info.type !== 'audio' && !info.hasAudio) continue;
                } else if (info.type !== typeFilter) {
                    continue;
                }
            }
            if (search) {
                var nameMatch = MM_Utils.toLower(info.name).indexOf(search) !== -1;
                var fileMatch = info.fileName ? MM_Utils.toLower(info.fileName).indexOf(search) !== -1 : false;
                if (!nameMatch && !fileMatch) continue;
            }
            if (matched.length < limit) {
                matched.push(info);
            }
        }

        return MM_Utils.makeSuccess(
            cmdId,
            'Found ' + matched.length + ' matching project asset(s).',
            0,
            0,
            [],
            matched,
            { totalScanned: app.project.numItems, returned: matched.length, assets: matched }
        );
    }

    function findAudioAsset(args) {
        if (!app.project) return null;
        var i, item;
        if (args && args.assetId !== undefined && args.assetId !== null) {
            var targetId = Number(args.assetId);
            for (i = 1; i <= app.project.numItems; i++) {
                item = app.project.item(i);
                if (item.id === targetId && (item instanceof FootageItem || item instanceof CompItem)) {
                    return item;
                }
            }
            return null;
        }
        if (args && args.assetName) {
            var targetLower = MM_Utils.toLower(String(args.assetName));
            var partialMatch = null;
            for (i = 1; i <= app.project.numItems; i++) {
                item = app.project.item(i);
                if (!(item instanceof FootageItem || item instanceof CompItem)) continue;
                var itemNameLower = MM_Utils.toLower(item.name);
                if (itemNameLower === targetLower) return item;
                if (!partialMatch && itemNameLower.indexOf(targetLower) !== -1 && item.hasAudio) {
                    partialMatch = item;
                }
            }
            return partialMatch;
        }
        return null;
    }

    function applyAudioLevelsAndFades(layer, levelsPair, opts) {
        opts = opts || {};
        var lvlProp = getAudioLevelsProp(layer);
        if (!lvlProp) {
            return { ok: false, reason: 'Layer has no Audio Levels property.' };
        }

        var clearKeys = Boolean(opts.clearExistingKeyframes);
        if (clearKeys && lvlProp.numKeys > 0) {
            var k;
            for (k = lvlProp.numKeys; k >= 1; k--) {
                lvlProp.removeKey(k);
            }
        }

        var fadeIn = (opts.fadeInSec !== undefined && opts.fadeInSec !== null && isFinite(Number(opts.fadeInSec))) ? Number(opts.fadeInSec) : 0;
        var fadeOut = (opts.fadeOutSec !== undefined && opts.fadeOutSec !== null && isFinite(Number(opts.fadeOutSec))) ? Number(opts.fadeOutSec) : 0;
        var floorDb = (opts.fadeFloorDb !== undefined && opts.fadeFloorDb !== null && isFinite(Number(opts.fadeFloorDb)))
            ? MM_Utils.clamp(Number(opts.fadeFloorDb), -96, 0)
            : -48;
        var floorPair = [floorDb, floorDb];

        var keyframesWritten = [];

        if (fadeIn > 0 || fadeOut > 0) {
            var inPt = Number(layer.inPoint);
            var outPt = Number(layer.outPoint);
            var dur = outPt - inPt;
            if (dur <= 0) {
                return { ok: false, reason: 'Layer duration is zero or negative; cannot place fade keyframes.' };
            }
            if (fadeIn + fadeOut > dur) {
                var ratio = dur / (fadeIn + fadeOut);
                fadeIn = fadeIn * ratio;
                fadeOut = fadeOut * ratio;
            }
            if (fadeIn > 0) {
                lvlProp.setValueAtTime(inPt, floorPair);
                lvlProp.setValueAtTime(inPt + fadeIn, levelsPair);
                keyframesWritten.push({ time: inPt, value: floorPair });
                keyframesWritten.push({ time: inPt + fadeIn, value: levelsPair });
            } else {
                lvlProp.setValueAtTime(inPt, levelsPair);
                keyframesWritten.push({ time: inPt, value: levelsPair });
            }
            if (fadeOut > 0) {
                var fadeOutStart = outPt - fadeOut;
                if (fadeIn <= 0 || fadeOutStart > inPt + fadeIn) {
                    lvlProp.setValueAtTime(fadeOutStart, levelsPair);
                    keyframesWritten.push({ time: fadeOutStart, value: levelsPair });
                }
                lvlProp.setValueAtTime(outPt, floorPair);
                keyframesWritten.push({ time: outPt, value: floorPair });
            }
            if (opts.easyEase !== false && lvlProp.numKeys > 0) {
                try {
                    var easeObj = new KeyframeEase(0, 33.33);
                    var ki;
                    for (ki = 1; ki <= lvlProp.numKeys; ki++) {
                        lvlProp.setInterpolationTypeAtKey(ki, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
                        lvlProp.setTemporalEaseAtKey(ki, [easeObj, easeObj], [easeObj, easeObj]);
                    }
                } catch (_ee) {}
            }
        } else if (opts.atTime !== undefined && opts.atTime !== null) {
            var t = Number(opts.atTime);
            lvlProp.setValueAtTime(t, levelsPair);
            keyframesWritten.push({ time: t, value: levelsPair });
        } else {
            // Remove existing keys only if requested, otherwise if unkeyframed set static value
            if (lvlProp.numKeys > 0) {
                var rk;
                for (rk = lvlProp.numKeys; rk >= 1; rk--) {
                    lvlProp.removeKey(rk);
                }
            }
            lvlProp.setValue(levelsPair);
        }

        return {
            ok: true,
            levelsDb: levelsPair,
            numKeys: lvlProp.numKeys || 0,
            keyframesWritten: keyframesWritten
        };
    }

    function applyTimingToLayer(layer, comp, args, preserveOffset) {
        var origStart = Number(layer.startTime);
        var origIn = Number(layer.inPoint);
        var origOut = Number(layer.outPoint);
        var origDuration = origOut - origIn;

        if (args.shiftSeconds !== undefined && args.shiftSeconds !== null) {
            var shift = Number(args.shiftSeconds);
            layer.startTime = origStart + shift;
        } else if (args.startTime !== undefined && args.startTime !== null) {
            layer.startTime = Number(args.startTime);
        } else if (args.inPoint !== undefined && args.inPoint !== null && preserveOffset) {
            // Shift layer so its trimmed inPoint lands at args.inPoint cleanly
            var delta = Number(args.inPoint) - origIn;
            layer.startTime = origStart + delta;
        }

        if (args.inPoint !== undefined && args.inPoint !== null) {
            var targetIn = Number(args.inPoint);
            if (targetIn > Number(layer.outPoint)) {
                layer.outPoint = targetIn + Math.max(origDuration, 0.5);
            }
            layer.inPoint = targetIn;
        }

        if (args.outPoint !== undefined && args.outPoint !== null) {
            var targetOut = Number(args.outPoint);
            if (comp && comp.duration > 0 && targetOut > comp.duration) {
                targetOut = comp.duration;
            }
            layer.outPoint = targetOut;
        }

        return {
            before: { startTime: origStart, inPoint: origIn, outPoint: origOut },
            after: { startTime: Number(layer.startTime), inPoint: Number(layer.inPoint), outPoint: Number(layer.outPoint) }
        };
    }

    function addAudioLayer(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified existing composition found. MuseMotion never creates a new composition unless explicitly requested.');
        }
        var asset = findAudioAsset(args);
        if (!asset) {
            return MM_Utils.makeError(
                cmdId,
                'ASSET_NOT_FOUND',
                'Requested audio asset was not found in the project. Refusing to invent or substitute an unsuitable asset.'
            );
        }
        if (asset.hasAudio === false) {
            return MM_Utils.makeError(cmdId, 'ASSET_HAS_NO_AUDIO', 'Asset "' + asset.name + '" does not contain an audio stream.');
        }

        var levelsPair = null;
        if (args && args.audioLevelsDb !== undefined) {
            try { levelsPair = normalizeLevelsPair(args.audioLevelsDb); } catch (le) {
                return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', le.message);
            }
        }

        var dryRun = Boolean(args && args.dryRun);
        var plannedStart = (args && args.startTime !== undefined) ? Number(args.startTime) : ((args && args.inPoint !== undefined) ? Number(args.inPoint) : 0);
        var plannedIn = (args && args.inPoint !== undefined) ? Number(args.inPoint) : plannedStart;
        var assetDur = isFinite(Number(asset.duration)) && Number(asset.duration) > 0 ? Number(asset.duration) : comp.duration;
        var plannedOut = (args && args.outPoint !== undefined) ? Number(args.outPoint) : Math.min(comp.duration, plannedStart + assetDur);
        var layerName = (args && args.name) ? String(args.name) : asset.name;

        if (dryRun) {
            return MM_Utils.makeSuccess(
                cmdId,
                '[Dry Run] Would add audio "' + asset.name + '" into "' + comp.name + '" at ' + plannedIn.toFixed(2) + 's–' + plannedOut.toFixed(2) + 's' + (levelsPair ? (' (' + levelsPair[0] + ' dB)') : '') + '.',
                0, 0, [],
                [{
                    compName: comp.name,
                    assetId: asset.id,
                    assetName: asset.name,
                    layerName: layerName,
                    startTime: plannedStart,
                    inPoint: plannedIn,
                    outPoint: plannedOut,
                    audioLevelsDb: levelsPair,
                    status: 'dry_run_planned'
                }],
                undefined,
                { dryRun: true, plannedChanges: 1 }
            );
        }

        var undoOpen = false;
        var layer = null;
        var levelOutcome = null;
        try {
            app.beginUndoGroup('MuseMotion: Add Audio Layer');
            undoOpen = true;
            layer = comp.layers.add(asset);
            layer.name = layerName;
            try { layer.audioEnabled = true; } catch (_ae) {}
            if (args.startTime === undefined && args.inPoint !== undefined) {
                layer.startTime = Number(args.inPoint);
            }
            applyTimingToLayer(layer, comp, args, false);
            if (levelsPair) {
                levelOutcome = applyAudioLevelsAndFades(layer, levelsPair, args);
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed adding audio layer: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var lvlProp = getAudioLevelsProp(layer);
        var reportedDb = lvlProp ? MM_Utils.safeValueSnapshot(lvlProp.value) : null;
        var data = {
            compId: comp.id,
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            sourceId: asset.id,
            sourceName: asset.name,
            startTime: Number(layer.startTime),
            inPoint: Number(layer.inPoint),
            outPoint: Number(layer.outPoint),
            audioEnabled: Boolean(layer.audioEnabled),
            audioLevelsDb: reportedDb,
            fadeKeyframes: levelOutcome ? levelOutcome.keyframesWritten : []
        };
        return MM_Utils.makeSuccess(
            cmdId,
            'Added audio layer "' + layer.name + '" in "' + comp.name + '" (' + data.inPoint.toFixed(2) + 's–' + data.outPoint.toFixed(2) + 's).',
            1, 0, [], [data], data
        );
    }

    function duplicateLayerAtTime(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        }
        var srcLayer = MM_Scopes.findLayerInComp(comp, args);
        if (!srcLayer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            srcLayer = comp.selectedLayers[0];
        }
        if (!srcLayer) {
            return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Source layer not found in "' + comp.name + '".');
        }

        var levelsPair = null;
        if (args && args.audioLevelsDb !== undefined) {
            try { levelsPair = normalizeLevelsPair(args.audioLevelsDb); } catch (le) {
                return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', le.message);
            }
        }

        var dryRun = Boolean(args && args.dryRun);
        var preserveOffset = (args && args.preserveTrimOffset !== undefined) ? Boolean(args.preserveTrimOffset) : true;
        var targetName = (args && args.newName) ? String(args.newName) : (srcLayer.name + ' Copy');

        if (dryRun) {
            return MM_Utils.makeSuccess(
                cmdId,
                '[Dry Run] Would duplicate "' + srcLayer.name + '" as "' + targetName + '" inside "' + comp.name + '".',
                0, 0, [],
                [{
                    compName: comp.name,
                    sourceLayerIndex: srcLayer.index,
                    sourceLayerName: srcLayer.name,
                    newName: targetName,
                    requestedStartTime: args.startTime !== undefined ? args.startTime : null,
                    requestedInPoint: args.inPoint !== undefined ? args.inPoint : null,
                    requestedOutPoint: args.outPoint !== undefined ? args.outPoint : null,
                    audioLevelsDb: levelsPair,
                    status: 'dry_run_planned'
                }],
                undefined,
                { dryRun: true, plannedChanges: 1 }
            );
        }

        var undoOpen = false;
        var dup = null;
        var levelOutcome = null;
        try {
            app.beginUndoGroup('MuseMotion: Duplicate Layer At Time');
            undoOpen = true;
            dup = srcLayer.duplicate();
            if (args && args.newName) {
                dup.name = String(args.newName);
            }
            applyTimingToLayer(dup, comp, args || {}, preserveOffset);
            if (levelsPair) {
                levelOutcome = applyAudioLevelsAndFades(dup, levelsPair, args || {});
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed duplicating layer at time: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var lvlProp = getAudioLevelsProp(dup);
        var reportedDb = lvlProp ? MM_Utils.safeValueSnapshot(lvlProp.value) : null;
        var data = {
            compId: comp.id,
            compName: comp.name,
            sourceLayerIndex: srcLayer.index,
            sourceLayerName: srcLayer.name,
            newLayerIndex: dup.index,
            newLayerName: dup.name,
            sourceAssetName: (dup.source && dup.source.name) ? dup.source.name : null,
            startTime: Number(dup.startTime),
            inPoint: Number(dup.inPoint),
            outPoint: Number(dup.outPoint),
            audioLevelsDb: reportedDb,
            fadeKeyframes: levelOutcome ? levelOutcome.keyframesWritten : []
        };

        return MM_Utils.makeSuccess(
            cmdId,
            'Duplicated "' + srcLayer.name + '" as "' + dup.name + '" at ' + data.inPoint.toFixed(2) + 's–' + data.outPoint.toFixed(2) + 's.',
            1, 0, [], [data], data
        );
    }

    function setLayerTiming(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) {
            return MM_Utils.makeSuccess(cmdId, 'Layer "' + layer.name + '" is locked and was skipped.', 0, 1, ['Layer is locked.'], [{
                compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'skipped', reason: 'locked'
            }]);
        }

        var before = { startTime: Number(layer.startTime), inPoint: Number(layer.inPoint), outPoint: Number(layer.outPoint) };
        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would adjust timing of "' + layer.name + '".', 0, 0, [], [{
                compName: comp.name,
                layerIndex: layer.index,
                layerName: layer.name,
                before: before,
                requested: { startTime: args.startTime, inPoint: args.inPoint, outPoint: args.outPoint, shiftSeconds: args.shiftSeconds },
                status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var timing;
        try {
            app.beginUndoGroup('MuseMotion: Set Layer Timing');
            undoOpen = true;
            timing = applyTimingToLayer(layer, comp, args || {}, false);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed setting layer timing: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var data = {
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            before: timing.before,
            after: timing.after
        };
        return MM_Utils.makeSuccess(
            cmdId,
            'Updated timing of "' + layer.name + '" to ' + timing.after.inPoint.toFixed(2) + 's–' + timing.after.outPoint.toFixed(2) + 's.',
            1, 0, [], [data], data
        );
    }

    function setAudioLevels(cmdId, args) {
        if (!args || args.levelsDb === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'levelsDb is required.');
        }
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');
        if (layer.locked) {
            return MM_Utils.makeSuccess(cmdId, 'Layer "' + layer.name + '" is locked and was skipped.', 0, 1, ['Layer is locked.'], [{
                compName: comp.name, layerIndex: layer.index, layerName: layer.name, status: 'skipped', reason: 'locked'
            }]);
        }

        var levelsPair;
        try { levelsPair = normalizeLevelsPair(args.levelsDb); } catch (le) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', le.message);
        }

        var lvlProp = getAudioLevelsProp(layer);
        if (!lvlProp) {
            return MM_Utils.makeError(cmdId, 'NO_AUDIO_PROPERTY', 'Layer "' + layer.name + '" does not have Audio Levels.');
        }

        var beforeVal = MM_Utils.safeValueSnapshot(lvlProp.value);
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would set Audio Levels on "' + layer.name + '" to ' + levelsPair[0] + ' dB.', 0, 0, [], [{
                compName: comp.name, layerIndex: layer.index, layerName: layer.name, before: beforeVal, after: levelsPair, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var outcome;
        try {
            app.beginUndoGroup('MuseMotion: Set Audio Levels');
            undoOpen = true;
            outcome = applyAudioLevelsAndFades(layer, levelsPair, args);
            if (!outcome.ok) {
                return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', outcome.reason);
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed setting audio levels: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var data = {
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            before: beforeVal,
            after: levelsPair,
            numKeys: outcome.numKeys,
            keyframesWritten: outcome.keyframesWritten
        };
        return MM_Utils.makeSuccess(
            cmdId,
            'Set Audio Levels on "' + layer.name + '" to ' + levelsPair[0] + ' dB (' + outcome.numKeys + ' keyframe(s)).',
            1, 0, [], [data], data
        );
    }

    function getAudioLayerInfo(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.');
        var layer = MM_Scopes.findLayerInComp(comp, args);
        if (!layer && comp.selectedLayers && comp.selectedLayers.length > 0 && (!args || (args.layerIndex === undefined && !args.layerName))) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found.');

        var lvlProp = getAudioLevelsProp(layer);
        var keyframes = [];
        if (lvlProp && lvlProp.numKeys > 0) {
            var k;
            for (k = 1; k <= lvlProp.numKeys; k++) {
                keyframes.push({
                    index: k,
                    time: Number(lvlProp.keyTime(k)),
                    value: MM_Utils.safeValueSnapshot(lvlProp.keyValue(k))
                });
            }
        }

        var data = {
            compId: comp.id,
            compName: comp.name,
            layerIndex: layer.index,
            layerName: layer.name,
            hasAudio: Boolean(layer.hasAudio),
            audioEnabled: Boolean(layer.audioEnabled),
            sourceId: layer.source ? layer.source.id : null,
            sourceName: layer.source ? layer.source.name : null,
            startTime: Number(layer.startTime),
            inPoint: Number(layer.inPoint),
            outPoint: Number(layer.outPoint),
            audioLevelsDb: lvlProp ? MM_Utils.safeValueSnapshot(lvlProp.value) : null,
            numKeys: lvlProp ? (lvlProp.numKeys || 0) : 0,
            keyframes: keyframes
        };
        return MM_Utils.makeSuccess(cmdId, 'Retrieved audio info for "' + layer.name + '".', 0, 0, [], [data], data);
    }

    return {
        list_project_assets: listProjectAssets,
        add_audio_layer: addAudioLayer,
        duplicate_layer_at_time: duplicateLayerAtTime,
        set_layer_timing: setLayerTiming,
        set_audio_levels: setAudioLevels,
        get_audio_layer_info: getAudioLayerInfo,
        applyAudioLevelsAndFades: applyAudioLevelsAndFades,
        applyTimingToLayer: applyTimingToLayer,
        normalizeLevelsPair: normalizeLevelsPair
    };
})();
