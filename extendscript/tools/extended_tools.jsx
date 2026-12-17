/*
 * MuseMotion Extended After Effects Tools (ES3)
 * Covers Groups 1-12 extensions: Comp/Project, Layers, Transform/Presets,
 * Text Animators, Effects/Masks/Color, Audio/Beats, Vision, Markers/Guides,
 * Render Status/Frame, and Batch/Intelligence Helpers.
 */

var MM_ExtendedTools = (function () {
    function getActiveCompOrErr(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return { ok: false, err: MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found.') };
        }
        return { ok: true, comp: comp };
    }

    function resolveLayerInComp(cmdId, comp, args) {
        var layer = null;
        if (args && args.layerIndex !== undefined && args.layerIndex !== null) {
            var idx = Number(args.layerIndex);
            if (idx >= 1 && idx <= comp.numLayers) layer = comp.layer(idx);
        } else if (args && args.layerName) {
            layer = comp.layer(String(args.layerName));
        } else if (comp.selectedLayers && comp.selectedLayers.length > 0) {
            layer = comp.selectedLayers[0];
        }
        if (!layer) {
            return { ok: false, err: MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Target layer not found in "' + comp.name + '".') };
        }
        return { ok: true, layer: layer };
    }

    function resolveProp(layer, propPath) {
        var parts = String(propPath || '').split('.');
        var cur = layer;
        var i;
        for (i = 0; i < parts.length; i++) {
            var seg = MM_Utils.trimStr(parts[i]);
            if (!seg) continue;
            if ((seg === 'Transform' || seg === 'Effects' || seg === 'Text' || seg === 'Masks') && cur === layer) {
                if (seg === 'Transform') cur = layer.property('ADBE Transform Group');
                else if (seg === 'Effects') cur = layer.property('ADBE Effect Parade');
                else if (seg === 'Text') cur = layer.property('ADBE Text Properties');
                else if (seg === 'Masks') cur = layer.property('ADBE Mask Parade');
            } else {
                cur = cur.property(seg);
            }
            if (!cur) return null;
        }
        return cur;
    }

    // === 1. Project & Compositions ===
    function createComposition(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var name = String(args.name || 'MuseMotion Comp');
        var w = args.width ? Math.round(Number(args.width)) : 1920;
        var h = args.height ? Math.round(Number(args.height)) : 1080;
        var par = args.pixelAspect ? Number(args.pixelAspect) : 1.0;
        var dur = args.duration ? Number(args.duration) : 10.0;
        var fps = args.frameRate ? Number(args.frameRate) : 30.0;
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create composition "' + name + '" (' + w + 'x' + h + ' @ ' + fps + 'fps, ' + dur + 's).', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        }
        var comp;
        app.beginUndoGroup('MuseMotion: Create Composition');
        try {
            comp = app.project.items.addComp(name, w, h, par, dur, fps);
            if (args.backgroundColor) {
                comp.bgColor = MM_Utils.normalizeColor(args.backgroundColor);
            }
            if (args.openInViewer !== false && typeof comp.openInViewer === 'function') {
                comp.openInViewer();
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed creating composition: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Created composition "' + comp.name + '" (' + w + 'x' + h + ').', 1, 0, [], [], {
            id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: comp.duration, frameRate: comp.frameRate
        });
    }

    function duplicateComposition(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would duplicate "' + r.comp.name + '".', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        }
        var dup;
        app.beginUndoGroup('MuseMotion: Duplicate Composition');
        try {
            dup = r.comp.duplicate();
            if (args.newName) dup.name = String(args.newName);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed duplicating composition: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Duplicated composition "' + r.comp.name + '" as "' + dup.name + '".', 1, 0, [], [], { id: dup.id, name: dup.name });
    }

    function setCompositionSettings(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var comp = r.comp;
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would update settings for "' + comp.name + '".', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        }
        app.beginUndoGroup('MuseMotion: Composition Settings');
        try {
            if (args.name) comp.name = String(args.name);
            if (args.width) comp.width = Math.round(Number(args.width));
            if (args.height) comp.height = Math.round(Number(args.height));
            if (args.duration) comp.duration = Number(args.duration);
            if (args.frameRate) comp.frameRate = Number(args.frameRate);
            if (args.backgroundColor) comp.bgColor = MM_Utils.normalizeColor(args.backgroundColor);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed updating composition settings: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated settings for "' + comp.name + '".', 1, 0, [], [], {
            id: comp.id, name: comp.name, width: comp.width, height: comp.height, duration: comp.duration, frameRate: comp.frameRate
        });
    }

    function findOrCreateFolder(name) {
        var i;
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FolderItem && it.name === name) return it;
        }
        return app.project.items.addFolder(name);
    }

    function importAsset(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var f = new File(String(args.filePath));
        if (!f.exists) return MM_Utils.makeError(cmdId, 'FILE_NOT_FOUND', 'Asset file does not exist: ' + args.filePath);
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would import "' + f.name + '".', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        }
        var item;
        app.beginUndoGroup('MuseMotion: Import Asset');
        try {
            var io = new ImportOptions(f);
            if (args.importAs === 'comp') io.importAs = ImportAsType.COMP;
            else if (args.importAs === 'comp_cropped') io.importAs = ImportAsType.COMP_CROPPED_LAYERS;
            item = app.project.importFile(io);
            if (args.targetFolderName && item) {
                item.parentFolder = findOrCreateFolder(String(args.targetFolderName));
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed importing asset: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Imported "' + item.name + '".', 1, 0, [], [], { id: item.id, name: item.name });
    }

    function relinkMissingFootage(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var dir = new Folder(String(args.searchDir));
        if (!dir.exists) return MM_Utils.makeError(cmdId, 'FILE_NOT_FOUND', 'Search directory does not exist.');
        var relinked = 0;
        var skipped = 0;
        var i;
        app.beginUndoGroup('MuseMotion: Relink Missing Footage');
        try {
            for (i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FootageItem && it.footageMissing) {
                    if (args.itemId && it.id !== Number(args.itemId)) continue;
                    var fname = it.file ? it.file.name : it.name;
                    var candidate = new File(dir.fsName + '/' + fname);
                    if (candidate.exists) {
                        if (!args.dryRun) it.replace(candidate);
                        relinked++;
                    } else {
                        skipped++;
                    }
                }
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed relinking footage: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, (args.dryRun ? '[Dry Run] Would relink ' : 'Relinked ') + relinked + ' footage item(s).', relinked, skipped, [], []);
    }

    function collectFiles(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var dir = new Folder(String(args.outputDir));
        if (!dir.exists) dir.create();
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would save project copy and collect footage references to "' + dir.fsName + '".', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        }
        var destProj = new File(dir.fsName + '/' + (app.project.file ? app.project.file.name : 'MuseMotion_Collected.aep'));
        var footageDir = new Folder(dir.fsName + '/(Footage)');
        if (!footageDir.exists) footageDir.create();
        var copied = 0;
        var i;
        app.beginUndoGroup('MuseMotion: Collect Files');
        try {
            for (i = 1; i <= app.project.numItems; i++) {
                var it = app.project.item(i);
                if (it instanceof FootageItem && it.file && it.file.exists && !it.footageMissing) {
                    var target = new File(footageDir.fsName + '/' + it.file.name);
                    if (it.file.copy(target)) {
                        it.replace(target);
                        copied++;
                    }
                }
            }
            app.project.save(destProj);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed collecting files: ' + e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Collected ' + copied + ' file(s) and saved project to "' + destProj.fsName + '".', copied + 1, 0, [], [], { projectPath: destProj.fsName, copiedFiles: copied });
    }

    // === 2. Layers ===
    function createAdjustmentLayer(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create Adjustment Layer.', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var layer;
        app.beginUndoGroup('MuseMotion: Create Adjustment Layer');
        try {
            layer = r.comp.layers.addSolid([1, 1, 1], String(args.name || 'Adjustment Layer'), r.comp.width, r.comp.height, r.comp.pixelAspect, args.duration ? Number(args.duration) : r.comp.duration);
            layer.adjustmentLayer = true;
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Created Adjustment Layer "' + layer.name + '".', 1, 0, [], [], { layerIndex: layer.index, layerName: layer.name });
    }

    function createNullLayer(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create Null layer.', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var layer;
        app.beginUndoGroup('MuseMotion: Create Null Layer');
        try {
            layer = r.comp.layers.addNull(args.duration ? Number(args.duration) : r.comp.duration);
            if (args.name) layer.name = String(args.name);
            if (args.threeD) layer.threeDLayer = true;
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Created Null "' + layer.name + '".', 1, 0, [], [], { layerIndex: layer.index, layerName: layer.name });
    }

    function createCameraLayer(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create Camera layer.', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var layer;
        app.beginUndoGroup('MuseMotion: Create Camera');
        try {
            layer = r.comp.layers.addCamera(String(args.name || 'Muse Camera'), [r.comp.width / 2, r.comp.height / 2]);
            if (args.twoNode === false) {
                layer.property('ADBE Camera Options Group').property('ADBE Camera Zoom').setValue(r.comp.width);
            }
            if (args.focalLength) {
                var zoomPx = (Number(args.focalLength) / 36.0) * r.comp.width;
                layer.property('ADBE Camera Options Group').property('ADBE Camera Zoom').setValue(zoomPx);
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Created Camera "' + layer.name + '".', 1, 0, [], [], { layerIndex: layer.index, layerName: layer.name });
    }

    function createLightLayer(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would create Light layer.', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var layer;
        app.beginUndoGroup('MuseMotion: Create Light');
        try {
            layer = r.comp.layers.addLight(String(args.name || 'Muse Light'), [r.comp.width / 2, r.comp.height / 2]);
            var ltMap = { point: LightType.POINT, spot: LightType.SPOT, parallel: LightType.PARALLEL, ambient: LightType.AMBIENT };
            if (args.lightType && ltMap[args.lightType]) layer.lightType = ltMap[args.lightType];
            if (args.color) layer.property('ADBE Light Options Group').property('ADBE Light Color').setValue(MM_Utils.normalizeColor(args.color));
            if (args.intensity !== undefined) layer.property('ADBE Light Options Group').property('ADBE Light Intensity').setValue(Number(args.intensity));
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Created Light "' + layer.name + '".', 1, 0, [], [], { layerIndex: layer.index, layerName: layer.name });
    }

    function setLayerParent(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer "' + lr.layer.name + '" is locked.');
        var parentLayer = null;
        if (args.parentLayerIndex && Number(args.parentLayerIndex) > 0) {
            parentLayer = r.comp.layer(Number(args.parentLayerIndex));
        } else if (args.parentLayerName) {
            parentLayer = r.comp.layer(String(args.parentLayerName));
        }
        app.beginUndoGroup('MuseMotion: Set Layer Parent');
        try {
            if (!parentLayer) lr.layer.parent = null;
            else if (args.withJump !== false && typeof lr.layer.setParentWithJump === 'function') lr.layer.setParentWithJump(parentLayer);
            else lr.layer.parent = parentLayer;
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated parent of "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function setBlendMode(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var map = {
            normal: BlendingMode.NORMAL, multiply: BlendingMode.MULTIPLY, screen: BlendingMode.SCREEN,
            overlay: BlendingMode.OVERLAY, add: BlendingMode.ADD, darken: BlendingMode.DARKEN,
            lighten: BlendingMode.LIGHTEN, soft_light: BlendingMode.SOFT_LIGHT, hard_light: BlendingMode.HARD_LIGHT,
            difference: BlendingMode.DIFFERENCE, exclusion: BlendingMode.EXCLUSION,
            color_dodge: BlendingMode.COLOR_DODGE, color_burn: BlendingMode.COLOR_BURN
        };
        var bm = map[String(args.blendMode || 'normal')];
        if (!bm) return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Unknown blend mode.');
        app.beginUndoGroup('MuseMotion: Set Blend Mode');
        lr.layer.blendingMode = bm;
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Set blend mode of "' + lr.layer.name + '" to ' + args.blendMode + '.', 1, 0, [], []);
    }

    function setTrackMatte(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var map = {
            none: TrackMatteType.NO_TRACK_MATTE, alpha: TrackMatteType.ALPHA,
            alpha_inverted: TrackMatteType.ALPHA_INVERTED, luma: TrackMatteType.LUMA,
            luma_inverted: TrackMatteType.LUMA_INVERTED
        };
        var tm = map[String(args.trackMatte || 'none')];
        app.beginUndoGroup('MuseMotion: Set Track Matte');
        try {
            if (args.matteLayerIndex && typeof lr.layer.setTrackMatte === 'function') {
                lr.layer.setTrackMatte(r.comp.layer(Number(args.matteLayerIndex)), tm);
            } else {
                lr.layer.trackMatteType = tm;
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Set track matte of "' + lr.layer.name + '" to ' + args.trackMatte + '.', 1, 0, [], []);
    }

    function splitLayer(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var t = (args.time !== undefined && args.time !== null) ? Number(args.time) : r.comp.time;
        var dup;
        app.beginUndoGroup('MuseMotion: Split Layer');
        try {
            var origOut = lr.layer.outPoint;
            dup = lr.layer.duplicate();
            lr.layer.outPoint = t;
            dup.inPoint = t;
            dup.outPoint = origOut;
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Split "' + lr.layer.name + '" at ' + t.toFixed(3) + 's.', 2, 0, [], [], { newLayerIndex: dup.index, splitTime: t });
    }

    function setLayerQuality(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        app.beginUndoGroup('MuseMotion: Set Layer Quality');
        try {
            if (args.quality === 'best') lr.layer.quality = LayerQuality.BEST;
            else if (args.quality === 'draft') lr.layer.quality = LayerQuality.DRAFT;
            else if (args.quality === 'wireframe') lr.layer.quality = LayerQuality.WIREFRAME;
            if (args.motionBlur !== undefined) lr.layer.motionBlur = Boolean(args.motionBlur);
            if (args.threeDLayer !== undefined) lr.layer.threeDLayer = Boolean(args.threeDLayer);
            if (args.collapseTransformation !== undefined && lr.layer.canSetCollapseTransformation) {
                lr.layer.collapseTransformation = Boolean(args.collapseTransformation);
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated quality settings for "' + lr.layer.name + '".', 1, 0, [], []);
    }

    // === 3. Transform & Animation ===
    function setLayerAnchor(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var t = (args.time !== undefined) ? Number(args.time) : r.comp.time;
        app.beginUndoGroup('MuseMotion: Set Anchor Point');
        try {
            var xf = lr.layer.property('ADBE Transform Group');
            var anchorProp = xf.property('ADBE Anchor Point');
            var posProp = xf.property('ADBE Position');
            if (args.centerAnchor && typeof lr.layer.sourceRectAtTime === 'function') {
                var rect = lr.layer.sourceRectAtTime(t, false);
                var newAnc = [rect.left + rect.width / 2, rect.top + rect.height / 2];
                var oldAnc = anchorProp.valueAtTime(t, false);
                var oldPos = posProp.valueAtTime(t, false);
                var dx = newAnc[0] - oldAnc[0];
                var dy = newAnc[1] - oldAnc[1];
                anchorProp.setValue(newAnc);
                posProp.setValue([oldPos[0] + dx, oldPos[1] + dy]);
            } else if (args.anchor) {
                anchorProp.setValue(args.anchor);
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated Anchor Point on "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function deleteKeyframe(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var prop = resolveProp(lr.layer, args.propertyPath);
        if (!prop) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Property not found: ' + args.propertyPath);
        if (prop.numKeys === 0) return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'No keyframes on property.');
        app.beginUndoGroup('MuseMotion: Delete Keyframe');
        try {
            var idx = args.keyIndex ? Number(args.keyIndex) : prop.nearestKeyIndex(Number(args.time || r.comp.time));
            prop.removeKey(idx);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Deleted keyframe from "' + prop.name + '".', 1, 0, [], []);
    }

    function listKeyframes(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        var prop = resolveProp(lr.layer, args.propertyPath);
        if (!prop) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Property not found: ' + args.propertyPath);
        var keys = [];
        var i;
        for (i = 1; i <= prop.numKeys; i++) {
            keys.push({
                index: i,
                time: prop.keyTime(i),
                value: MM_Utils.safeValueSnapshot(prop.keyValue(i))
            });
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + keys.length + ' keyframe(s).', 0, 0, [], [], { property: prop.name, keyframes: keys });
    }

    function setKeyframeInterpolation(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var prop = resolveProp(lr.layer, args.propertyPath);
        if (!prop) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Property not found.');
        if (prop.numKeys === 0) return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'Property has no keyframes.');
        var typeMap = { bezier: KeyframeInterpolationType.BEZIER, hold: KeyframeInterpolationType.HOLD, linear: KeyframeInterpolationType.LINEAR };
        var inT = typeMap[args.inType] || KeyframeInterpolationType.BEZIER;
        var outT = typeMap[args.outType || args.inType] || inT;
        var inInf = args.inInfluence !== undefined ? MM_Utils.clamp(Number(args.inInfluence), 0.1, 100) : 33.33;
        var outInf = args.outInfluence !== undefined ? MM_Utils.clamp(Number(args.outInfluence), 0.1, 100) : inInf;
        var inSpd = args.inSpeed !== undefined ? Number(args.inSpeed) : 0;
        var outSpd = args.outSpeed !== undefined ? Number(args.outSpeed) : 0;
        var dims = MM_Utils.countDimensionsForEase(prop);
        var inArr = [], outArr = [], d;
        var inEase = new KeyframeEase(inSpd, inInf);
        var outEase = new KeyframeEase(outSpd, outInf);
        for (d = 0; d < dims; d++) { inArr.push(inEase); outArr.push(outEase); }
        var indices = (MM_JSON.isArray(args.keyIndices) && args.keyIndices.length > 0) ? args.keyIndices : null;
        var changed = 0, i;
        app.beginUndoGroup('MuseMotion: Keyframe Interpolation');
        try {
            var count = indices ? indices.length : prop.numKeys;
            for (i = 0; i < count; i++) {
                var kIdx = indices ? Number(indices[i]) : (i + 1);
                if (kIdx >= 1 && kIdx <= prop.numKeys) {
                    prop.setInterpolationTypeAtKey(kIdx, inT, outT);
                    if (inT === KeyframeInterpolationType.BEZIER || outT === KeyframeInterpolationType.BEZIER) {
                        prop.setTemporalEaseAtKey(kIdx, inArr, outArr);
                    }
                    changed++;
                }
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated interpolation on ' + changed + ' keyframe(s).', changed, 0, [], []);
    }

    function getExpression(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        var prop = resolveProp(lr.layer, args.propertyPath);
        if (!prop) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Property not found.');
        return MM_Utils.makeSuccess(cmdId, 'Read expression for "' + prop.name + '".', 0, 0, [], [], {
            property: prop.name,
            canSetExpression: Boolean(prop.canSetExpression),
            expressionEnabled: Boolean(prop.expressionEnabled),
            expression: prop.expression || ''
        });
    }

    function applyEaseAll(prop, influence) {
        var dims = MM_Utils.countDimensionsForEase(prop);
        var eObj = new KeyframeEase(0, influence || 50);
        var arr = [], d, k;
        for (d = 0; d < dims; d++) arr.push(eObj);
        for (k = 1; k <= prop.numKeys; k++) {
            prop.setInterpolationTypeAtKey(k, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
            prop.setTemporalEaseAtKey(k, arr, arr);
        }
    }

    function applyAnimationPreset(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var layer = lr.layer;
        var t0 = args.startTime !== undefined ? Number(args.startTime) : layer.inPoint;
        var dur = args.duration !== undefined ? Number(args.duration) : 0.45;
        var preset = String(args.preset || 'pop');
        var xf = layer.property('ADBE Transform Group');
        var scaleP = xf.property('ADBE Scale');
        var posP = xf.property('ADBE Position');
        var opP = xf.property('ADBE Opacity');
        app.beginUndoGroup('MuseMotion: Apply Preset ' + preset);
        try {
            if (preset === 'pop' || preset === 'bounce') {
                var baseScale = scaleP.valueAtTime(t0, false);
                var peak = preset === 'bounce' ? 1.15 : 1.08;
                scaleP.setValueAtTime(t0, [0, 0]);
                scaleP.setValueAtTime(t0 + dur * 0.65, [baseScale[0] * peak, baseScale[1] * peak]);
                scaleP.setValueAtTime(t0 + dur, baseScale);
                applyEaseAll(scaleP, 60);
                opP.setValueAtTime(t0, 0);
                opP.setValueAtTime(t0 + dur * 0.35, 100);
                applyEaseAll(opP, 45);
            } else if (preset === 'fade') {
                opP.setValueAtTime(t0, 0);
                opP.setValueAtTime(t0 + dur, 100);
                applyEaseAll(opP, 50);
            } else if (preset === 'slide') {
                var basePos = posP.valueAtTime(t0, false);
                var dist = args.amount ? Number(args.amount) : 160;
                var dir = args.direction || 'up';
                var offset = [0, dist];
                if (dir === 'down') offset = [0, -dist];
                else if (dir === 'left') offset = [dist, 0];
                else if (dir === 'right') offset = [-dist, 0];
                posP.setValueAtTime(t0, [basePos[0] + offset[0], basePos[1] + offset[1]]);
                posP.setValueAtTime(t0 + dur, basePos);
                applyEaseAll(posP, 65);
                opP.setValueAtTime(t0, 0);
                opP.setValueAtTime(t0 + dur * 0.5, 100);
            } else if (preset === 'zoom_in' || preset === 'zoom_out') {
                var s0 = scaleP.valueAtTime(t0, false);
                var amt = args.amount ? Number(args.amount) : 118;
                var targetScale = [amt, amt];
                if (preset === 'zoom_in') {
                    scaleP.setValueAtTime(t0, s0);
                    scaleP.setValueAtTime(t0 + dur, targetScale);
                } else {
                    scaleP.setValueAtTime(t0, targetScale);
                    scaleP.setValueAtTime(t0 + dur, s0);
                }
                applyEaseAll(scaleP, 55);
            } else if (preset === 'wiggle') {
                posP.expression = 'wiggle(2, ' + (args.amount || 12) + ')';
            } else if (preset === 'typewriter' && layer instanceof TextLayer) {
                var anim = layer.Text.Animators.addProperty('ADBE Text Animator');
                anim.name = 'Muse Typewriter';
                anim.property('ADBE Text Animator Properties').addProperty('ADBE Text Opacity').setValue(0);
                var sel = anim.property('ADBE Text Selectors').addProperty('ADBE Text Selector');
                var startP = sel.property('ADBE Text Percent Start');
                startP.setValueAtTime(t0, 0);
                startP.setValueAtTime(t0 + dur, 100);
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Applied "' + preset + '" animation preset to "' + layer.name + '".', 1, 0, [], []);
    }

    function copyAnimationBetweenLayers(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var src = args.sourceLayerIndex ? r.comp.layer(Number(args.sourceLayerIndex)) : r.comp.layer(String(args.sourceLayerName || ''));
        var dst = r.comp.layer(Number(args.targetLayerIndex));
        if (!src || !dst) return MM_Utils.makeError(cmdId, 'LAYER_NOT_FOUND', 'Source or target layer not found.');
        if (dst.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Target layer is locked.');
        var propNames = (MM_JSON.isArray(args.properties) && args.properties.length > 0) ? args.properties : ['Position', 'Scale', 'Rotation', 'Opacity'];
        var offset = args.timeOffset ? Number(args.timeOffset) : 0;
        var copied = 0, i, k;
        app.beginUndoGroup('MuseMotion: Copy Animation');
        try {
            for (i = 0; i < propNames.length; i++) {
                var sp = src.property('ADBE Transform Group').property(propNames[i]);
                var dp = dst.property('ADBE Transform Group').property(propNames[i]);
                if (sp && dp && sp.numKeys > 0) {
                    for (k = 1; k <= sp.numKeys; k++) {
                        dp.setValueAtTime(sp.keyTime(k) + offset, sp.keyValue(k));
                        copied++;
                    }
                    applyEaseAll(dp, 33.33);
                }
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Copied ' + copied + ' keyframe(s) from "' + src.name + '" to "' + dst.name + '".', copied, 0, [], []);
    }

    // === 4. Text & Typography ===
    function listInstalledFonts(cmdId, args) {
        var search = args && args.search ? MM_Utils.toLower(String(args.search)) : '';
        var limit = args && args.limit ? Math.min(Number(args.limit), 500) : 150;
        var fonts = [];
        if (app.fonts && app.fonts.allFonts) {
            var all = app.fonts.allFonts;
            var i, j;
            for (i = 0; i < all.length && fonts.length < limit; i++) {
                var fam = all[i];
                for (j = 0; j < fam.length && fonts.length < limit; j++) {
                    var f = fam[j];
                    var ps = f.postScriptName || '';
                    var disp = (f.familyName || '') + ' ' + (f.styleName || '');
                    if (!search || MM_Utils.toLower(ps + ' ' + disp).indexOf(search) !== -1) {
                        fonts.push({ postScriptName: ps, family: f.familyName, style: f.styleName });
                    }
                }
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + fonts.length + ' installed font(s).', 0, 0, [], [], { fonts: fonts });
    }

    function setTextAnimator(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (!(lr.layer instanceof TextLayer)) return MM_Utils.makeError(cmdId, 'INVALID_LAYER_TYPE', 'Target layer is not a TextLayer.');
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var t0 = args.startTime !== undefined ? Number(args.startTime) : lr.layer.inPoint;
        var dur = args.duration !== undefined ? Number(args.duration) : 0.6;
        app.beginUndoGroup('MuseMotion: Set Text Animator');
        try {
            var anim = lr.layer.Text.Animators.addProperty('ADBE Text Animator');
            anim.name = String(args.animatorName || 'Muse Animator');
            var props = anim.property('ADBE Text Animator Properties');
            if (args.opacity !== undefined) props.addProperty('ADBE Text Opacity').setValue(Number(args.opacity));
            if (args.positionOffset) props.addProperty('ADBE Text Position 3D').setValue(args.positionOffset);
            if (args.scaleOffset) props.addProperty('ADBE Text Scale 3D').setValue(args.scaleOffset);
            if (args.rotation !== undefined) props.addProperty('ADBE Text Rotation').setValue(Number(args.rotation));
            var sel = anim.property('ADBE Text Selectors').addProperty('ADBE Text Selector');
            var startP = sel.property('ADBE Text Percent Start');
            startP.setValueAtTime(t0, 0);
            startP.setValueAtTime(t0 + dur, 100);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Added Text Animator to "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function animateTextIn(cmdId, args) {
        var styleMap = { fade_up: 'slide', pop: 'pop', typewriter: 'typewriter', slide_in: 'slide', blur_in: 'fade' };
        var mapped = { compId: args.compId, compName: args.compName, layerIndex: args.layerIndex, layerName: args.layerName, preset: styleMap[args.style] || 'pop', startTime: args.startTime, duration: args.duration || 0.5 };
        return applyAnimationPreset(cmdId, mapped);
    }

    function animateTextOut(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var endT = args.endTime !== undefined ? Number(args.endTime) : lr.layer.outPoint;
        var dur = args.duration !== undefined ? Number(args.duration) : 0.4;
        var opP = lr.layer.property('ADBE Transform Group').property('ADBE Opacity');
        app.beginUndoGroup('MuseMotion: Animate Text Out');
        opP.setValueAtTime(Math.max(lr.layer.inPoint, endT - dur), 100);
        opP.setValueAtTime(endT, 0);
        applyEaseAll(opP, 50);
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Animated text exit on "' + lr.layer.name + '".', 1, 0, [], []);
    }

    // === 5. Effects & Masks ===
    function removeEffect(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var parade = lr.layer.property('ADBE Effect Parade');
        var ef = args.effectIndex ? parade.property(Number(args.effectIndex)) : parade.property(String(args.effectName || ''));
        if (!ef) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Effect not found.');
        app.beginUndoGroup('MuseMotion: Remove Effect');
        ef.remove();
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Removed effect from "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function buildMaskShape(bounds, isEllipse) {
        var l = bounds[0], t = bounds[1], w = bounds[2], h = bounds[3];
        var s = new Shape();
        s.closed = true;
        if (isEllipse) {
            var cx = l + w / 2, cy = t + h / 2, rx = w / 2, ry = h / 2, k = 0.5522847;
            s.vertices = [[cx, t], [l + w, cy], [cx, t + h], [l, cy]];
            s.inTangents = [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]];
            s.outTangents = [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]];
        } else {
            s.vertices = [[l, t], [l + w, t], [l + w, t + h], [l, t + h]];
        }
        return s;
    }

    function addMask(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var bounds = args.bounds || [r.comp.width * 0.1, r.comp.height * 0.1, r.comp.width * 0.8, r.comp.height * 0.8];
        app.beginUndoGroup('MuseMotion: Add Mask');
        try {
            var mask = lr.layer.property('ADBE Mask Parade').addProperty('ADBE Mask Atom');
            mask.property('ADBE Mask Shape').setValue(buildMaskShape(bounds, args.shape === 'ellipse'));
            if (args.feather !== undefined) mask.property('ADBE Mask Feather').setValue([Number(args.feather), Number(args.feather)]);
            if (args.expansion !== undefined) mask.property('ADBE Mask Expansion').setValue(Number(args.expansion));
            if (args.inverted) mask.inverted = true;
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Added mask to "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function setMaskProp(cmdId, args, propMatchName, val) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var mask = lr.layer.property('ADBE Mask Parade').property(Number(args.maskIndex || 1));
        if (!mask) return MM_Utils.makeError(cmdId, 'PROPERTY_NOT_FOUND', 'Mask not found.');
        app.beginUndoGroup('MuseMotion: Update Mask');
        mask.property(propMatchName).setValue(val);
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated mask on "' + lr.layer.name + '".', 1, 0, [], []);
    }

    function quickAddEffect(cmdId, args, matchNames, configureFn) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        if (lr.layer.locked) return MM_Utils.makeError(cmdId, 'LAYER_LOCKED', 'Layer is locked.');
        var parade = lr.layer.property('ADBE Effect Parade');
        var ef = null, i;
        app.beginUndoGroup('MuseMotion: Add Effect');
        try {
            for (i = 0; i < matchNames.length && !ef; i++) {
                try { ef = parade.addProperty(matchNames[i]); } catch (_e) {}
            }
            if (!ef) {
                app.endUndoGroup();
                return MM_Utils.makeError(cmdId, 'EFFECT_NOT_FOUND', 'None of the requested effect matchNames exist in this AE version.');
            }
            if (configureFn) configureFn(ef);
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Applied "' + ef.name + '" to "' + lr.layer.name + '".', 1, 0, [], []);
    }

    // === 6. Audio & Sound Design ===
    function listAudioLayers(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var out = [], i;
        for (i = 1; i <= r.comp.numLayers; i++) {
            var l = r.comp.layer(i);
            if (l.hasAudio) {
                out.push({ index: l.index, name: l.name, audioEnabled: l.audioEnabled, inPoint: l.inPoint, outPoint: l.outPoint, startTime: l.startTime });
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + out.length + ' audio layer(s).', 0, 0, [], [], { layers: out });
    }

    function detectAudioPeaksAndBeats(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        var peaks = [];
        var minGap = args && args.minGapSeconds ? Number(args.minGapSeconds) : 0.4;
        var lastT = -999;
        if (lr.ok) {
            var audioGrp = lr.layer.property('ADBE Audio Group');
            var levels = audioGrp ? audioGrp.property('ADBE Audio Levels') : null;
            if (levels && levels.numKeys > 0) {
                var k;
                for (k = 1; k <= levels.numKeys; k++) {
                    var t = levels.keyTime(k);
                    if (t - lastT >= minGap) { peaks.push({ time: t, source: 'audio_keyframe' }); lastT = t; }
                }
            }
            if (lr.layer.marker && lr.layer.marker.numKeys > 0) {
                var m;
                for (m = 1; m <= lr.layer.marker.numKeys; m++) {
                    var mt = lr.layer.marker.keyTime(m);
                    if (mt - lastT >= minGap) { peaks.push({ time: mt, source: 'layer_marker' }); lastT = mt; }
                }
            }
        }
        if (peaks.length === 0) {
            // Fallback: structural cadence grid based on comp frameRate & duration
            var step = Math.max(minGap, 1.5);
            var cur = 0.5;
            while (cur < r.comp.duration && peaks.length < 32) {
                peaks.push({ time: Number(cur.toFixed(3)), source: 'cadence_estimate' });
                cur += step;
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Detected ' + peaks.length + ' beat/peak timestamp(s).', 0, 0, [], [], { beats: peaks });
    }

    function addMarkersFromBeats(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would add ' + args.timestamps.length + ' beat markers.', 0, 0, [], [], { dryRun: true, plannedChanges: args.timestamps.length });
        var prefix = args.prefix || 'Beat ';
        var i;
        app.beginUndoGroup('MuseMotion: Add Beat Markers');
        for (i = 0; i < args.timestamps.length; i++) {
            var mv = new MarkerValue(prefix + (i + 1));
            r.comp.markerProperty.setValueAtTime(Number(args.timestamps[i]), mv);
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Added ' + args.timestamps.length + ' marker(s) to "' + r.comp.name + '".', args.timestamps.length, 0, [], []);
    }

    function placeSfxAtTimes(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would place SFX at ' + args.placements.length + ' timestamp(s).', 0, 0, [], [], { dryRun: true, plannedChanges: args.placements.length });
        var asset = null, i;
        for (i = 1; i <= app.project.numItems && !asset; i++) {
            var it = app.project.item(i);
            if (args.assetId && it.id === Number(args.assetId)) asset = it;
            else if (args.assetName && it.name === String(args.assetName)) asset = it;
        }
        if (!asset && args.filePath) {
            var f = new File(String(args.filePath));
            if (f.exists) asset = app.project.importFile(new ImportOptions(f));
        }
        if (!asset) return MM_Utils.makeError(cmdId, 'ASSET_NOT_FOUND', 'Audio asset not found.');
        app.beginUndoGroup('MuseMotion: Place SFX At Times');
        var placed = 0;
        try {
            for (i = 0; i < args.placements.length; i++) {
                var p = args.placements[i];
                var l = r.comp.layers.add(asset);
                l.startTime = Number(p.time);
                if (p.name) l.name = String(p.name);
                var lvl = l.property('ADBE Audio Group').property('ADBE Audio Levels');
                var g = p.gainDb !== undefined ? Number(p.gainDb) : 0;
                if (p.fadeInSec && p.fadeInSec > 0) {
                    lvl.setValueAtTime(l.inPoint, [-48, -48]);
                    lvl.setValueAtTime(l.inPoint + Number(p.fadeInSec), [g, g]);
                } else {
                    lvl.setValue([g, g]);
                }
                if (p.fadeOutSec && p.fadeOutSec > 0) {
                    lvl.setValueAtTime(Math.max(l.inPoint, l.outPoint - Number(p.fadeOutSec)), [g, g]);
                    lvl.setValueAtTime(l.outPoint, [-48, -48]);
                }
                placed++;
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Placed SFX "' + asset.name + '" at ' + placed + ' timestamp(s).', placed, 0, [], []);
    }

    // === 7. Vision ===
    function captureFrames(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var frames = [], i;
        for (i = 0; i < args.timestamps.length; i++) {
            var res = MM_ReadTools.capture_current_frame(cmdId + '_' + i, { compId: r.comp.id, time: Number(args.timestamps[i]) });
            if (res && res.status === 'completed' && res.data) {
                frames.push(res.data);
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Captured ' + frames.length + ' frame(s) from "' + r.comp.name + '".', 0, 0, [], [], { compName: r.comp.name, frames: frames });
    }

    function analyzeSceneCuts(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var minGap = args && args.minGapSeconds ? Number(args.minGapSeconds) : 0.2;
        var rawTimes = [0], i;
        for (i = 1; i <= r.comp.numLayers; i++) {
            var l = r.comp.layer(i);
            if (l.enabled && !l.nullLayer) {
                rawTimes.push(Number(l.inPoint.toFixed(3)));
                rawTimes.push(Number(l.outPoint.toFixed(3)));
            }
        }
        rawTimes.sort(function (a, b) { return a - b; });
        var cuts = [];
        for (i = 0; i < rawTimes.length; i++) {
            if (cuts.length === 0 || (rawTimes[i] - cuts[cuts.length - 1]) >= minGap) {
                if (rawTimes[i] >= 0 && rawTimes[i] <= r.comp.duration) cuts.push(rawTimes[i]);
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Detected ' + cuts.length + ' scene cut boundary timestamp(s).', 0, 0, [], [], { compName: r.comp.name, cuts: cuts });
    }

    function getLayerThumbnail(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var lr = resolveLayerInComp(cmdId, r.comp, args);
        if (!lr.ok) return lr.err;
        var prevSolo = lr.layer.solo;
        var t = args.time !== undefined ? Number(args.time) : r.comp.time;
        lr.layer.solo = true;
        var res = MM_ReadTools.capture_current_frame(cmdId, { compId: r.comp.id, time: t });
        lr.layer.solo = prevSolo;
        return res;
    }

    // === 8. Markers, Guides & Organization ===
    function deleteMarker(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var mp = (args.layerIndex || args.layerName) ? resolveLayerInComp(cmdId, r.comp, args).layer.marker : r.comp.markerProperty;
        if (!mp || mp.numKeys === 0) return MM_Utils.makeError(cmdId, 'KEYFRAME_NOT_FOUND', 'No markers found.');
        app.beginUndoGroup('MuseMotion: Delete Marker');
        var idx = args.markerIndex ? Number(args.markerIndex) : mp.nearestKeyIndex(Number(args.time || r.comp.time));
        mp.removeKey(idx);
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Deleted marker #' + idx + '.', 1, 0, [], []);
    }

    function addGuide(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (typeof r.comp.addGuide !== 'function') return MM_Utils.makeError(cmdId, 'UNSUPPORTED_API', 'comp.addGuide requires AE 2019+.');
        app.beginUndoGroup('MuseMotion: Add Guide');
        r.comp.addGuide(args.orientation === 'vertical' ? 1 : 0, Number(args.position));
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Added ' + args.orientation + ' guide at ' + args.position + '.', 1, 0, [], []);
    }

    function labelLayers(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var changed = 0, i;
        app.beginUndoGroup('MuseMotion: Label Layers');
        for (i = 1; i <= r.comp.numLayers; i++) {
            var l = r.comp.layer(i);
            var match = false;
            if (args.layerIndices && MM_Utils.indexOfArray(args.layerIndices, l.index) !== -1) match = true;
            else if (args.namePattern && MM_Utils.toLower(l.name).indexOf(MM_Utils.toLower(args.namePattern)) !== -1) match = true;
            else if (!args.layerIndices && !args.namePattern && l.selected) match = true;
            if (match && !l.locked) { l.label = Math.round(Number(args.label)); changed++; }
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Updated label on ' + changed + ' layer(s).', changed, 0, [], []);
    }

    function organizeProjectFolders(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would organize project items into Comps, Footage, Audio, Solids.', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var moved = 0, i;
        app.beginUndoGroup('MuseMotion: Organize Project');
        var fComps = findOrCreateFolder('01_Comps');
        var fFootage = findOrCreateFolder('02_Footage');
        var fAudio = findOrCreateFolder('03_Audio');
        var fSolids = findOrCreateFolder('04_Solids');
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FolderItem) continue;
            if (it instanceof CompItem) { it.parentFolder = fComps; moved++; }
            else if (it instanceof FootageItem) {
                if (it.mainSource instanceof SolidSource) { it.parentFolder = fSolids; moved++; }
                else if (it.hasAudio && !it.hasVideo) { it.parentFolder = fAudio; moved++; }
                else { it.parentFolder = fFootage; moved++; }
            }
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Organized ' + moved + ' project item(s).', moved, 0, [], []);
    }

    // === 12. Batch & Intelligence Helpers ===
    function projectHealthReport(cmdId) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var missingFootage = [], unusedItems = [], emptyComps = [], i;
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FootageItem) {
                if (it.footageMissing) missingFootage.push({ id: it.id, name: it.name });
                if (it.usedIn && it.usedIn.length === 0) unusedItems.push({ id: it.id, name: it.name });
            } else if (it instanceof CompItem && it.numLayers === 0) {
                emptyComps.push({ id: it.id, name: it.name });
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Project health report ready.', 0, 0, [], [], {
            totalItems: app.project.numItems,
            missingFootageCount: missingFootage.length,
            missingFootage: missingFootage,
            unusedItemsCount: unusedItems.length,
            unusedItems: unusedItems.slice(0, 30),
            emptyCompsCount: emptyComps.length,
            emptyComps: emptyComps
        });
    }

    function deleteComposition(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        if (args.dryRun) return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would delete composition "' + r.comp.name + '".', 0, 0, [], [], { dryRun: true, plannedChanges: 1 });
        var cname = r.comp.name;
        app.beginUndoGroup('MuseMotion: Delete Composition');
        r.comp.remove();
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Deleted composition "' + cname + '".', 1, 0, [], []);
    }

    function executePlan(cmdId, args) {
        if (!MM_JSON.isArray(args.steps) || args.steps.length === 0) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'steps array is required.');
        }
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Planned ' + args.steps.length + ' step(s) for atomic execution.', 0, 0, [], args.steps, { dryRun: true, plannedChanges: args.steps.length });
        }
        var results = [], changed = 0, i;
        app.beginUndoGroup('MuseMotion Plan: ' + String(args.planName || 'Batch'));
        try {
            for (i = 0; i < args.steps.length; i++) {
                var st = args.steps[i];
                var subJson = MM_JSON.stringify({ id: cmdId + '_s' + i, tool: st.tool, arguments: st.arguments || {} });
                var subRes = MM_JSON.parse(MM_Dispatcher.execute(subJson));
                results.push({ step: i + 1, tool: st.tool, status: subRes.status, summary: subRes.summary, error: subRes.error });
                if (subRes.status === 'completed') changed += (subRes.changed || 1);
                else if (args.stopOnError !== false) {
                    app.endUndoGroup();
                    try { app.executeCommand(16); } catch (_u) {}
                    return MM_Utils.makeError(cmdId, 'PLAN_STEP_FAILED', 'Step ' + (i + 1) + ' (' + st.tool + ') failed and rolled back: ' + (subRes.error ? subRes.error.message : subRes.summary), results);
                }
            }
        } catch (e) {
            app.endUndoGroup();
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', e.toString());
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Executed plan (' + results.length + ' steps) in one Undo group.', changed, 0, [], results, { steps: results });
    }

    function getProjectSnapshot(cmdId, args) {
        if (!app.project) return MM_Utils.makeError(cmdId, 'NO_PROJECT', 'No project open.');
        var active = app.project.activeItem instanceof CompItem ? app.project.activeItem : null;
        var comps = [], i, l;
        var maxL = args && args.maxLayersPerComp ? Number(args.maxLayersPerComp) : 60;
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem) {
                var cObj = { id: it.id, name: it.name, width: it.width, height: it.height, duration: it.duration, frameRate: it.frameRate, numLayers: it.numLayers, isActive: active && active.id === it.id };
                if (args && args.includeLayers !== false) {
                    cObj.layers = [];
                    for (l = 1; l <= Math.min(it.numLayers, maxL); l++) {
                        var lay = it.layer(l);
                        cObj.layers.push({ index: lay.index, name: lay.name, inPoint: lay.inPoint, outPoint: lay.outPoint, enabled: lay.enabled, locked: lay.locked, isText: lay instanceof TextLayer });
                    }
                }
                comps.push(cObj);
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Snapshot ready (' + comps.length + ' compositions).', 0, 0, [], [], {
            projectName: app.project.file ? app.project.file.name : 'Untitled Project',
            activeCompId: active ? active.id : null,
            activeCompName: active ? active.name : null,
            activeTime: active ? active.time : null,
            compositions: comps
        });
    }

    function findLayers(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok && !args.includeAllComps) return r.err;
        var comps = args.includeAllComps ? MM_Scopes.getAllComps() : [r.comp];
        var matches = [], cIdx, lIdx;
        for (cIdx = 0; cIdx < comps.length; cIdx++) {
            var c = comps[cIdx];
            for (lIdx = 1; lIdx <= c.numLayers; lIdx++) {
                var l = c.layer(lIdx);
                if (args.nameContains && MM_Utils.toLower(l.name).indexOf(MM_Utils.toLower(args.nameContains)) === -1) continue;
                if (args.layerType === 'text' && !(l instanceof TextLayer)) continue;
                if (args.layerType === 'null' && !l.nullLayer) continue;
                if (args.layerType === 'adjustment' && !l.adjustmentLayer) continue;
                if (args.layerType === 'camera' && !(l instanceof CameraLayer)) continue;
                if (args.layerType === 'light' && !(l instanceof LightLayer)) continue;
                matches.push({ compId: c.id, compName: c.name, layerIndex: l.index, layerName: l.name, inPoint: l.inPoint, outPoint: l.outPoint });
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Found ' + matches.length + ' matching layer(s).', 0, 0, [], [], { matches: matches });
    }

    function replaceFontEverywhere(cmdId, args) {
        return MM_TextTools.set_font(cmdId, { scope: 'all_compositions', font: args.font, dryRun: Boolean(args.dryRun) });
    }

    function applyStyleToLayers(cmdId, args) {
        var r = getActiveCompOrErr(cmdId, args);
        if (!r.ok) return r.err;
        var changed = 0, i;
        app.beginUndoGroup('MuseMotion: Apply Style');
        for (i = 1; i <= r.comp.numLayers; i++) {
            var l = r.comp.layer(i);
            var ok = (args.layerIndices && MM_Utils.indexOfArray(args.layerIndices, l.index) !== -1) ||
                     (args.namePattern && MM_Utils.toLower(l.name).indexOf(MM_Utils.toLower(args.namePattern)) !== -1) ||
                     (!args.layerIndices && !args.namePattern && l.selected);
            if (ok && !l.locked) {
                if (args.opacity !== undefined) l.property('ADBE Transform Group').property('ADBE Opacity').setValue(Number(args.opacity));
                if (l instanceof TextLayer && (args.font || args.fontSize || args.color)) {
                    var tp = l.property('ADBE Text Properties').property('ADBE Text Document');
                    var td = tp.value;
                    if (args.font) td.font = String(args.font);
                    if (args.fontSize) td.fontSize = Number(args.fontSize);
                    if (args.color) td.fillColor = MM_Utils.normalizeColor(args.color);
                    tp.setValue(td);
                }
                changed++;
            }
        }
        app.endUndoGroup();
        return MM_Utils.makeSuccess(cmdId, 'Applied style to ' + changed + ' layer(s).', changed, 0, [], []);
    }

    return {
        create_composition: createComposition,
        duplicate_composition: duplicateComposition,
        set_composition_settings: setCompositionSettings,
        import_asset: importAsset,
        relink_missing_footage: relinkMissingFootage,
        collect_files: collectFiles,
        create_adjustment_layer: createAdjustmentLayer,
        create_null_layer: createNullLayer,
        create_camera_layer: createCameraLayer,
        create_light_layer: createLightLayer,
        set_layer_parent: setLayerParent,
        set_blend_mode: setBlendMode,
        set_track_matte: setTrackMatte,
        split_layer: splitLayer,
        set_layer_quality: setLayerQuality,
        set_layer_anchor: setLayerAnchor,
        delete_keyframe: deleteKeyframe,
        list_keyframes: listKeyframes,
        set_keyframe_interpolation: setKeyframeInterpolation,
        get_expression: getExpression,
        apply_animation_preset: applyAnimationPreset,
        copy_animation_between_layers: copyAnimationBetweenLayers,
        list_installed_fonts: listInstalledFonts,
        set_text_animator: setTextAnimator,
        animate_text_in: animateTextIn,
        animate_text_out: animateTextOut,
        remove_effect: removeEffect,
        add_mask: addMask,
        set_mask_path: function (id, a) { return setMaskProp(id, a, 'ADBE Mask Shape', buildMaskShape(a.bounds || [100, 100, 400, 400], false)); },
        set_mask_feather: function (id, a) { return setMaskProp(id, a, 'ADBE Mask Feather', [Number(a.feather), Number(a.feather)]); },
        set_mask_expansion: function (id, a) { return setMaskProp(id, a, 'ADBE Mask Expansion', Number(a.expansion)); },
        apply_color_correction: function (id, a) {
            var m = { levels: ['ADBE Pro Levels2'], curves: ['ADBE CurvesCustom'], hue_saturation: ['ADBE HUE SATURATION'], lumetri: ['ADBE Lumetri'] };
            return quickAddEffect(id, a, m[a.mode] || ['ADBE Pro Levels2'], null);
        },
        apply_blur_sharpen: function (id, a) {
            var m = { gaussian: ['ADBE Gaussian Blur 2', 'ADBE Gaussian Blur'], fast_box: ['ADBE Box Blur2'], directional: ['ADBE Motion Blur'], sharpen: ['ADBE Sharpen'] };
            return quickAddEffect(id, a, m[a.mode] || ['ADBE Gaussian Blur 2'], function (ef) { try { ef.property(1).setValue(Number(a.amount)); } catch (_e) {} });
        },
        apply_glow: function (id, a) { return quickAddEffect(id, a, ['ADBE Glo2'], null); },
        apply_drop_shadow: function (id, a) { return quickAddEffect(id, a, ['ADBE Drop Shadow'], null); },
        apply_grain: function (id, a) { return quickAddEffect(id, a, ['ADBE Add Grain', 'ADBE Noise2'], null); },
        apply_vignette: function (id, a) { return quickAddEffect(id, a, ['CC Vignette', 'ADBE Ramp'], null); },
        apply_chroma_key: function (id, a) { return quickAddEffect(id, a, ['Keylight 906', 'ADBE Color Key'], null); },
        list_audio_layers: listAudioLayers,
        detect_audio_peaks_and_beats: detectAudioPeaksAndBeats,
        add_markers_from_beats: addMarkersFromBeats,
        place_sfx_at_times: placeSfxAtTimes,
        capture_frame: MM_ReadTools.capture_current_frame,
        capture_frames: captureFrames,
        get_waveform_or_audio_summary: detectAudioPeaksAndBeats,
        analyze_scene_cuts: analyzeSceneCuts,
        get_layer_thumbnail: getLayerThumbnail,
        delete_marker: deleteMarker,
        add_guide: addGuide,
        label_layers: labelLayers,
        organize_project_folders: organizeProjectFolders,
        get_render_status: MM_RenderTools.list_render_queue,
        render_frame_to_image: MM_ReadTools.capture_current_frame,
        export_comp_as_video: function (id, a) {
            var q = MM_RenderTools.add_to_render_queue(id, a);
            if (q && q.status === 'completed' && a.outputPath) MM_RenderTools.set_render_output(id, { outputPath: a.outputPath });
            if (a.startImmediately && !a.dryRun) return MM_RenderTools.start_render(id, {});
            return q;
        },
        export_comp_as_gif: function (id, a) { return MM_RenderTools.add_to_render_queue(id, a); },
        cancel_render: function (id) {
            try { if (app.project && app.project.renderQueue) app.project.renderQueue.stopRendering(); } catch (_e) {}
            return MM_Utils.makeSuccess(id, 'Requested After Effects Render Queue stop.', 1, 0, [], []);
        },
        execute_plan: executePlan,
        project_health_report: projectHealthReport,
        delete_composition: deleteComposition,
        get_project_snapshot: getProjectSnapshot,
        find_layers: findLayers,
        replace_font_everywhere: replaceFontEverywhere,
        apply_style_to_layers: applyStyleToLayers
    };
})();
