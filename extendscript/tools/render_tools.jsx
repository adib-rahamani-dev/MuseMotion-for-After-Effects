/*
 * MuseMotion Project & Render Queue Tools (ES3)
 * Tools:
 * - save_project
 * - add_to_render_queue
 * - set_render_output
 * - start_render
 */

var MM_RenderTools = (function () {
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
            // Note: app.project.renderQueue.render() blocks ExtendScript synchronously until render finishes.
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
        save_project: saveProject,
        add_to_render_queue: addToRenderQueue,
        set_render_output: setRenderOutput,
        start_render: startRender
    };
})();
