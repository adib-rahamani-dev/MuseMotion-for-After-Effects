/*
 * MuseMotion Text & Font Tools (ES3)
 * Tools:
 * - set_font
 * - set_font_size
 * - set_text_color
 * - replace_text
 * - set_text_alignment
 * - set_tracking
 * - set_leading
 */

var MM_TextTools = (function () {
    function runTextBatch(cmdId, args, actionLabel, mutatorFn) {
        var dryRun = Boolean(args && args.dryRun);
        var resolved = MM_Scopes.resolveTargets(args, { defaultScope: 'selected_layers', textOnly: true });
        if (!resolved.ok) {
            return MM_Utils.makeError(cmdId, resolved.code, resolved.message);
        }

        var targets = resolved.targets;
        var warnings = resolved.warnings.slice(0);
        var details = [];
        var changed = 0;
        var plannedChanges = 0;
        var skipped = 0;
        var i, comp, layer, textProp, td;
        var undoOpen = false;

        if (!dryRun && targets.length > 0) {
            app.beginUndoGroup('MuseMotion: ' + actionLabel);
            undoOpen = true;
        }

        try {
            for (i = 0; i < targets.length; i++) {
                comp = targets[i].comp;
                layer = targets[i].layer;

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
                    textProp = layer.property('ADBE Text Properties').property('ADBE Text Document');
                    if (textProp.numKeys > 0 && (args.atTime === undefined || args.atTime === null)) {
                        skipped++;
                        warnings.push('Text Document on "' + layer.name + '" in "' + comp.name + '" is keyframed and no atTime was specified; skipped.');
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'skipped',
                            reason: 'keyframed_without_time'
                        });
                        continue;
                    }

                    td = (args.atTime !== undefined && args.atTime !== null) ? textProp.valueAtTime(Number(args.atTime), false) : textProp.value;
                    var outcome = mutatorFn(td, layer, comp);
                    if (outcome.skip) {
                        skipped++;
                        if (outcome.warning) warnings.push(outcome.warning);
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'skipped',
                            reason: outcome.reason || 'no_change'
                        });
                        continue;
                    }

                    if (dryRun) {
                        plannedChanges++;
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'dry_run_planned',
                            before: outcome.before,
                            after: outcome.after
                        });
                    } else {
                        if (args.atTime !== undefined && args.atTime !== null) {
                            textProp.setValueAtTime(Number(args.atTime), td);
                        } else {
                            textProp.setValue(td);
                        }
                        changed++;
                        details.push({
                            compName: comp.name,
                            layerIndex: layer.index,
                            layerName: layer.name,
                            status: 'changed',
                            before: outcome.before,
                            after: outcome.after
                        });
                    }
                } catch (layerErr) {
                    skipped++;
                    warnings.push('Error modifying "' + layer.name + '" in "' + comp.name + '": ' + layerErr.toString());
                    details.push({
                        compName: comp.name,
                        layerIndex: layer.index,
                        layerName: layer.name,
                        status: 'skipped',
                        reason: layerErr.toString()
                    });
                }
            }
        } finally {
            if (undoOpen) {
                app.endUndoGroup();
            }
        }

        var summary;
        if (dryRun) {
            summary = '[Dry Run] ' + actionLabel + ': ' + plannedChanges + ' layer(s) would change, ' + skipped + ' skipped.';
        } else {
            summary = actionLabel + ': ' + changed + ' layer(s) updated, ' + skipped + ' skipped.';
        }

        return MM_Utils.makeSuccess(cmdId, summary, changed, skipped, warnings, details, undefined, dryRun ? { dryRun: true, plannedChanges: plannedChanges } : undefined);
    }

    function setFont(cmdId, args) {
        if (!args || !args.font) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'font (PostScript font name) is required.');
        }
        var targetFont = String(args.font);
        return runTextBatch(cmdId, args, 'Set Font (' + targetFont + ')', function (td) {
            var prevFont = td.font;
            td.font = targetFont;
            return { before: prevFont, after: targetFont };
        });
    }

    function setFontSize(cmdId, args) {
        if (!args || args.fontSize === undefined || args.fontSize === null || !isFinite(Number(args.fontSize)) || Number(args.fontSize) <= 0) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'fontSize must be a positive number.');
        }
        var size = Number(args.fontSize);
        return runTextBatch(cmdId, args, 'Set Font Size (' + size + ')', function (td) {
            var prev = td.fontSize;
            td.fontSize = size;
            return { before: prev, after: size };
        });
    }

    function setTextColor(cmdId, args) {
        if (!args || args.color === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'color is required (#RRGGBB or [r, g, b]).');
        }
        var rgb;
        try {
            rgb = MM_Utils.normalizeColor(args.color);
        } catch (e) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', e.message, e.toString());
        }
        return runTextBatch(cmdId, args, 'Set Text Color', function (td) {
            var prev = td.applyFill ? MM_Utils.safeValueSnapshot(td.fillColor) : null;
            td.applyFill = true;
            td.fillColor = rgb;
            return { before: prev, after: rgb };
        });
    }

    function replaceText(cmdId, args) {
        if (!args || args.replaceWith === undefined) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'replaceWith string is required.');
        }
        var mode = args.mode || (args.searchText !== undefined ? 'substring' : 'set_text');
        var search = args.searchText !== undefined ? String(args.searchText) : '';
        var replacement = String(args.replaceWith);
        var matchCase = args.matchCase !== undefined ? Boolean(args.matchCase) : true;

        return runTextBatch(cmdId, args, 'Replace Text', function (td, layer, comp) {
            var original = td.text;
            var updated = original;
            if (mode === 'set_text') {
                updated = replacement;
            } else {
                if (!search) {
                    return { skip: true, reason: 'empty_search' };
                }
                if (matchCase) {
                    updated = original.split(search).join(replacement);
                } else {
                    var lowerOrig = original.toLowerCase();
                    var lowerSearch = search.toLowerCase();
                    var idx = lowerOrig.indexOf(lowerSearch);
                    if (idx === -1) {
                        return { skip: true, reason: 'no_match' };
                    }
                    var buf = '';
                    var pos = 0;
                    while (idx !== -1) {
                        buf += original.substring(pos, idx) + replacement;
                        pos = idx + search.length;
                        idx = lowerOrig.indexOf(lowerSearch, pos);
                    }
                    buf += original.substring(pos);
                    updated = buf;
                }
                if (updated === original) {
                    return { skip: true, reason: 'no_match' };
                }
            }
            td.text = updated;
            return { before: original, after: updated };
        });
    }

    function setTextAlignment(cmdId, args) {
        if (!args || !args.alignment) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'alignment is required (left, center, right, full_left, full_center, full_right, full).');
        }
        var map = {
            'left': ParagraphJustification.LEFT_JUSTIFY,
            'center': ParagraphJustification.CENTER_JUSTIFY,
            'right': ParagraphJustification.RIGHT_JUSTIFY,
            'full_left': ParagraphJustification.FULL_JUSTIFY_LASTLINE_LEFT,
            'full_center': ParagraphJustification.FULL_JUSTIFY_LASTLINE_CENTER,
            'full_right': ParagraphJustification.FULL_JUSTIFY_LASTLINE_RIGHT,
            'full': ParagraphJustification.FULL_JUSTIFY_LASTLINE_FULL
        };
        var key = MM_Utils.toLower(String(args.alignment));
        if (!map[key]) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'Unsupported alignment: ' + args.alignment);
        }
        var targetJustification = map[key];
        return runTextBatch(cmdId, args, 'Set Text Alignment (' + key + ')', function (td) {
            var prev = String(td.justification);
            td.justification = targetJustification;
            return { before: prev, after: key };
        });
    }

    function setTracking(cmdId, args) {
        if (!args || args.tracking === undefined || !isFinite(Number(args.tracking))) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'tracking must be a finite number.');
        }
        var val = Number(args.tracking);
        return runTextBatch(cmdId, args, 'Set Tracking (' + val + ')', function (td) {
            var prev = td.tracking;
            td.tracking = val;
            return { before: prev, after: val };
        });
    }

    function setLeading(cmdId, args) {
        if (!args || (args.leading === undefined && args.autoLeading === undefined)) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'leading (number) or autoLeading (boolean) is required.');
        }
        var useAuto = Boolean(args.autoLeading) || args.leading === 'auto';
        var val = useAuto ? null : Number(args.leading);
        if (!useAuto && (!isFinite(val) || val < 0)) {
            return MM_Utils.makeError(cmdId, 'INVALID_ARGUMENT', 'leading must be a non-negative number or "auto".');
        }
        return runTextBatch(cmdId, args, 'Set Leading', function (td) {
            var prev = td.autoLeading ? 'auto' : td.leading;
            if (useAuto) {
                td.autoLeading = true;
                return { before: prev, after: 'auto' };
            }
            td.autoLeading = false;
            td.leading = val;
            return { before: prev, after: val };
        });
    }

    return {
        set_font: setFont,
        set_font_size: setFontSize,
        set_text_color: setTextColor,
        replace_text: replaceText,
        set_text_alignment: setTextAlignment,
        set_tracking: setTracking,
        set_leading: setLeading
    };
})();
