/*
 * MuseMotion Project, Checkpoint & Render Queue Tools (ES3)
 * Tools:
 * - save_project_copy (non-overwriting checkpoint/backup)
 * - save_project (never silently overwrites a different existing file)
 * - list_render_queue
 * - add_to_render_queue
 * - set_render_output (never silently overwrites existing output file)
 * - remove_render_queue_item
 * - start_render
 */

var MM_RenderTools = (function () {
    function pad2(n) {
        return n < 10 ? ('0' + n) : String(n);
    }

    function timestampSuffix() {
        var d = new Date();
        return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' +
            pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
    }

    function saveProjectCopy(cmdId, args) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        if (!args || !args.directory) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'directory is required for save_project_copy.');
        }
        var dirPath = String(args.directory).replace(/[\/\\]+$/, '');
        var baseName = app.project.file ? String(app.project.file.name).replace(/\.aep$/i, '') : 'Untitled_Project';
        var label = args.label ? ('_' + String(args.label).replace(/[^a-zA-Z0-9_-]/g, '_')) : '';
        var fileName = baseName + '_checkpoint' + label + '_' + timestampSuffix() + '.aep';
        var targetFile = new File(dirPath + '/' + fileName);

        // Guarantee non-overwrite even within the same second
        var counter = 1;
        while (targetFile.exists && counter < 100) {
            fileName = baseName + '_checkpoint' + label + '_' + timestampSuffix() + '_' + counter + '.aep';
            targetFile = new File(dirPath + '/' + fileName);
            counter++;
        }
        if (targetFile.exists) {
            return MM_Utils.makeError(cmdId, 'FILE_EXISTS_OVERWRITE_BLOCKED', 'Could not allocate unique checkpoint filename without overwriting.');
        }

        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would save checkpoint copy to "' + targetFile.fsName + '".', 0, 0, [], [{
                path: targetFile.fsName, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        try {
            if (targetFile.parent && !targetFile.parent.exists) {
                targetFile.parent.create();
            }
            app.project.save(targetFile);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed saving project checkpoint: ' + e.toString(), e.toString());
        }

        return MM_Utils.makeSuccess(cmdId, 'Saved non-overwriting checkpoint copy to "' + targetFile.fsName + '".', 1, 0, [], [{
            path: targetFile.fsName, status: 'checkpoint_saved'
        }], { path: targetFile.fsName });
    }

    function saveProject(cmdId, args) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        var targetPath = (args && args.path) ? String(args.path) : null;
        var currentPath = app.project.file ? app.project.file.fsName : null;
        if (!targetPath && !currentPath) {
            return MM_Utils.makeError(
                cmdId,
                'PROJECT_UNSAVED_PATH_REQUIRED',
                'Project has never been saved. Provide a safe "path" argument to save_project to avoid triggering an interactive OS dialog.'
            );
        }

        var allowOverwrite = Boolean(args && args.allowOverwrite);
        if (targetPath) {
            var checkFile = new File(targetPath);
            var isDifferentTarget = !currentPath || (checkFile.fsName !== currentPath);
            if (checkFile.exists && isDifferentTarget && !allowOverwrite) {
                return MM_Utils.makeError(
                    cmdId,
                    'FILE_EXISTS_OVERWRITE_BLOCKED',
                    'Target file "' + targetPath + '" already exists. Refusing silent overwrite; use save_project_copy or explicitly pass allowOverwrite=true with approval.'
                );
            }
        }

        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would save project to "' + (targetPath || currentPath) + '".', 0, 0, [], [{
                path: targetPath || currentPath,
                status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        try {
            if (targetPath) {
                var f = new File(targetPath);
                if (f.parent && !f.parent.exists) {
                    f.parent.create();
                }
                app.project.save(f);
            } else {
                app.project.save();
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed to save project: ' + e.toString(), e.toString());
        }

        var savedPath = app.project.file ? app.project.file.fsName : targetPath;
        return MM_Utils.makeSuccess(cmdId, 'Project saved to "' + savedPath + '".', 1, 0, [], [{
            path: savedPath,
            status: 'saved'
        }], { path: savedPath });
    }

    function listRenderQueue(cmdId) {
        if (!app.project) {
            return MM_Utils.makeError(cmdId, 'PROJECT_NOT_OPEN', 'No After Effects project is currently open.');
        }
        var rq = app.project.renderQueue;
        var items = [];
        var i;
        if (rq && rq.numItems > 0) {
            for (i = 1; i <= rq.numItems; i++) {
                var it = rq.item(i);
                var omFile = null;
                try {
                    if (it.outputModule(1) && it.outputModule(1).file) {
                        omFile = it.outputModule(1).file.fsName;
                    }
                } catch (_e) {}
                items.push({
                    index: i,
                    compName: it.comp ? it.comp.name : null,
                    status: String(it.status),
                    outputPath: omFile
                });
            }
        }
        return MM_Utils.makeSuccess(cmdId, 'Render Queue contains ' + items.length + ' item(s).', 0, 0, [], items, { items: items });
    }

    function addToRenderQueue(cmdId, args) {
        var comp = MM_Scopes.findComp(args);
        if (!comp) {
            return MM_Utils.makeError(cmdId, 'NO_ACTIVE_COMP', 'No active or specified composition found to add to Render Queue.');
        }
        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would add "' + comp.name + '" to Render Queue.', 0, 0, [], [{
                compName: comp.name,
                status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        var rqItem;
        try {
            app.beginUndoGroup('MuseMotion: Add to Render Queue');
            undoOpen = true;
            rqItem = app.project.renderQueue.items.add(comp);
            if (args && args.renderSettingsTemplate) {
                rqItem.applyTemplate(String(args.renderSettingsTemplate));
            }
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed adding composition to Render Queue: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        var itemIndex = app.project.renderQueue.numItems;
        return MM_Utils.makeSuccess(cmdId, 'Added "' + comp.name + '" to Render Queue (item #' + itemIndex + ').', 1, 0, [], [{
            compName: comp.name,
            renderQueueIndex: itemIndex,
            status: 'queued'
        }], { renderQueueIndex: itemIndex, compName: comp.name });
    }

    function setRenderOutput(cmdId, args) {
        if (!args || !args.outputPath) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'outputPath is required.');
        }
        var rq = app.project.renderQueue;
        if (!rq || rq.numItems === 0) {
            return MM_Utils.makeError(cmdId, 'RENDER_QUEUE_EMPTY', 'Render Queue has no items.');
        }
        var itemIdx = (args.renderQueueIndex !== undefined) ? Number(args.renderQueueIndex) : rq.numItems;
        if (itemIdx < 1 || itemIdx > rq.numItems) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'renderQueueIndex ' + itemIdx + ' out of range (1..' + rq.numItems + ').');
        }
        var omIdx = (args.outputModuleIndex !== undefined) ? Number(args.outputModuleIndex) : 1;
        var rqItem = rq.item(itemIdx);
        var om = rqItem.outputModule(omIdx);
        if (!om) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Output module #' + omIdx + ' not found on Render Queue item #' + itemIdx + '.');
        }

        var outPath = String(args.outputPath);
        var outFileCheck = new File(outPath);
        if (outFileCheck.exists && !args.allowOverwrite) {
            return MM_Utils.makeError(
                cmdId,
                'FILE_EXISTS_OVERWRITE_BLOCKED',
                'Render output file "' + outPath + '" already exists. Refusing silent overwrite unless allowOverwrite=true is explicitly approved.'
            );
        }

        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would set Render Queue item #' + itemIdx + ' output to "' + outPath + '".', 0, 0, [], [{
                renderQueueIndex: itemIdx,
                outputModuleIndex: omIdx,
                outputPath: outPath,
                status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }

        var undoOpen = false;
        try {
            app.beginUndoGroup('MuseMotion: Set Render Output');
            undoOpen = true;
            if (args.outputModuleTemplate) {
                om.applyTemplate(String(args.outputModuleTemplate));
            }
            var outFile = new File(outPath);
            if (outFile.parent && !outFile.parent.exists) {
                outFile.parent.create();
            }
            om.file = outFile;
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed setting render output: ' + e.toString(), e.toString());
        } finally {
            if (undoOpen) app.endUndoGroup();
        }

        return MM_Utils.makeSuccess(cmdId, 'Set output for Render Queue item #' + itemIdx + ' to "' + outPath + '".', 1, 0, [], [{
            renderQueueIndex: itemIdx,
            outputModuleIndex: omIdx,
            outputPath: outPath,
            status: 'configured'
        }], { renderQueueIndex: itemIdx, outputPath: outPath });
    }

    function removeRenderQueueItem(cmdId, args) {
        var rq = app.project.renderQueue;
        if (!rq || rq.numItems === 0) {
            return MM_Utils.makeError(cmdId, 'RENDER_QUEUE_EMPTY', 'Render Queue has no items.');
        }
        var idx = Number(args && args.renderQueueIndex);
        if (!isFinite(idx) || idx < 1 || idx > rq.numItems) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'renderQueueIndex out of range.');
        }
        if (args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would remove Render Queue item #' + idx + '.', 0, 0, [], [{
                renderQueueIndex: idx, status: 'dry_run_planned'
            }], undefined, { dryRun: true, plannedChanges: 1 });
        }
        try {
            rq.item(idx).remove();
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Failed removing Render Queue item: ' + e.toString(), e.toString());
        }
        return MM_Utils.makeSuccess(cmdId, 'Removed Render Queue item #' + idx + '.', 1, 0, [], [{ renderQueueIndex: idx, status: 'removed' }]);
    }

    function startRender(cmdId, args) {
        var rq = app.project.renderQueue;
        if (!rq || rq.numItems === 0) {
            return MM_Utils.makeError(cmdId, 'RENDER_QUEUE_EMPTY', 'Render Queue has no items to render.');
        }

        var queuedCount = 0;
        var i;
        for (i = 1; i <= rq.numItems; i++) {
            if (rq.item(i).status === RQItemStatus.QUEUED) {
                queuedCount++;
            }
        }
        if (queuedCount === 0) {
            return MM_Utils.makeError(cmdId, 'RENDER_QUEUE_EMPTY', 'No Render Queue items have status QUEUED.');
        }

        if (args && args.dryRun) {
            return MM_Utils.makeSuccess(cmdId, '[Dry Run] Would start rendering ' + queuedCount + ' queued item(s). Note: renderQueue.render() runs synchronously in After Effects.', 0, 0, [
                'After Effects ExtendScript renderQueue.render() is blocking until completion.'
            ], [{ queuedCount: queuedCount, status: 'dry_run_planned' }], undefined, { dryRun: true, plannedChanges: queuedCount });
        }

        try {
            rq.render();
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'EXECUTION_ERROR', 'Render Queue failed: ' + e.toString(), e.toString());
        }

        return MM_Utils.makeSuccess(cmdId, 'Render Queue completed for ' + queuedCount + ' queued item(s).', queuedCount, 0, [], [{
            queuedCount: queuedCount,
            status: 'rendered'
        }]);
    }

    return {
        save_project_copy: saveProjectCopy,
        save_project: saveProject,
        list_render_queue: listRenderQueue,
        add_to_render_queue: addToRenderQueue,
        set_render_output: setRenderOutput,
        remove_render_queue_item: removeRenderQueueItem,
        start_render: startRender
    };
})();
