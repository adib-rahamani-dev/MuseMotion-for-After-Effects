/*
 * MuseMotion Scope Resolution (ES3)
 * Resolves compositions and layers according to the 5 supported execution scopes:
 * - selected_layers
 * - active_composition
 * - all_compositions
 * - layers_matching_name
 * - text_layers_only
 */

var MM_Scopes = (function () {
    function getAllComps() {
        var comps = [];
        if (!app.project) return comps;
        var i, item;
        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (item instanceof CompItem) {
                comps.push(item);
            }
        }
        return comps;
    }

    function getActiveComp() {
        if (!app.project) return null;
        var item = app.project.activeItem;
        if (item && (item instanceof CompItem)) {
            return item;
        }
        return null;
    }

    function findComp(args) {
        if (!app.project) return null;
        if (args && args.compId !== undefined && args.compId !== null) {
            var idNum = Number(args.compId);
            var i, item;
            for (i = 1; i <= app.project.numItems; i++) {
                item = app.project.item(i);
                if ((item instanceof CompItem) && item.id === idNum) {
                    return item;
                }
            }
            return null;
        }
        if (args && args.compName) {
            var targetName = MM_Utils.toLower(args.compName);
            var j, cItem;
            for (j = 1; j <= app.project.numItems; j++) {
                cItem = app.project.item(j);
                if ((cItem instanceof CompItem) && MM_Utils.toLower(cItem.name) === targetName) {
                    return cItem;
                }
            }
            return null;
        }
        return getActiveComp();
    }

    function findLayerInComp(comp, args) {
        if (!comp) return null;
        if (args && args.layerIndex !== undefined && args.layerIndex !== null) {
            var idx = Number(args.layerIndex);
            if (idx >= 1 && idx <= comp.numLayers) {
                return comp.layer(idx);
            }
            return null;
        }
        if (args && args.layerName) {
            var target = MM_Utils.toLower(args.layerName);
            var i, layer;
            for (i = 1; i <= comp.numLayers; i++) {
                layer = comp.layer(i);
                if (MM_Utils.toLower(layer.name) === target) {
                    return layer;
                }
            }
        }
        return null;
    }

    function resolveTargets(args, options) {
        options = options || {};
        var scope = (args && args.scope) ? String(args.scope) : (options.defaultScope || 'active_composition');
        var textOnly = Boolean(options.textOnly) || (scope === 'text_layers_only');
        var targets = [];
        var warnings = [];
        var comps = [];
        var i, j, comp, layer;

        if (!app.project) {
            return { ok: false, code: 'PROJECT_NOT_OPEN', message: 'No After Effects project is open.' };
        }

        if (scope === 'selected_layers') {
            comp = findComp(args);
            if (!comp) {
                return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active or specified composition found for selected_layers.' };
            }
            var selected = comp.selectedLayers;
            if (!selected || selected.length === 0) {
                return { ok: true, targets: [], warnings: ['No layers are currently selected in "' + comp.name + '".'] };
            }
            for (i = 0; i < selected.length; i++) {
                layer = selected[i];
                if (textOnly && !MM_Utils.isTextLayer(layer)) {
                    continue;
                }
                targets.push({ comp: comp, layer: layer });
            }
            return { ok: true, targets: targets, warnings: warnings };
        }

        if (scope === 'active_composition') {
            comp = findComp(args);
            if (!comp) {
                return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active or specified composition found.' };
            }
            comps = [comp];
        } else if (scope === 'all_compositions') {
            comps = getAllComps();
            if (comps.length === 0) {
                return { ok: true, targets: [], warnings: ['Project contains no compositions.'] };
            }
        } else if (scope === 'layers_matching_name') {
            if (!args || !args.namePattern) {
                return { ok: false, code: 'INVALID_ARGUMENT', message: 'namePattern is required when scope is layers_matching_name.' };
            }
            if (args.compName || args.compId !== undefined) {
                comp = findComp(args);
                if (!comp) {
                    return { ok: false, code: 'COMP_NOT_FOUND', message: 'Specified composition not found.' };
                }
                comps = [comp];
            } else if (args.includeAllComps) {
                comps = getAllComps();
            } else {
                comp = getActiveComp();
                if (comp) {
                    comps = [comp];
                } else {
                    comps = getAllComps();
                }
            }
        } else if (scope === 'text_layers_only') {
            if (args && (args.compName || args.compId !== undefined)) {
                comp = findComp(args);
                if (!comp) {
                    return { ok: false, code: 'COMP_NOT_FOUND', message: 'Specified composition not found.' };
                }
                comps = [comp];
            } else if (args && args.includeAllComps === false) {
                comp = getActiveComp();
                if (!comp) {
                    return { ok: false, code: 'NO_ACTIVE_COMP', message: 'No active composition found.' };
                }
                comps = [comp];
            } else {
                // Default for text_layers_only without explicit comp: active comp if available, else all comps
                comp = getActiveComp();
                comps = comp ? [comp] : getAllComps();
            }
        } else {
            return { ok: false, code: 'INVALID_ARGUMENT', message: 'Unsupported scope: ' + scope };
        }

        for (i = 0; i < comps.length; i++) {
            comp = comps[i];
            for (j = 1; j <= comp.numLayers; j++) {
                layer = comp.layer(j);
                if (scope === 'layers_matching_name') {
                    if (!MM_Utils.matchesPattern(layer.name, args.namePattern, args.matchMode || 'contains')) {
                        continue;
                    }
                }
                if (textOnly && !MM_Utils.isTextLayer(layer)) {
                    continue;
                }
                targets.push({ comp: comp, layer: layer });
            }
        }

        return { ok: true, targets: targets, warnings: warnings };
    }

    return {
        getAllComps: getAllComps,
        getActiveComp: getActiveComp,
        findComp: findComp,
        findLayerInComp: findLayerInComp,
        resolveTargets: resolveTargets
    };
})();
