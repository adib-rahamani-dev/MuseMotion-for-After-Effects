/*
 * MuseMotion ExtendScript Utility Helpers (ES3)
 */

var MM_Utils = (function () {
    function makeError(cmdId, code, message, technicalDetails) {
        return {
            id: cmdId || 'unknown',
            status: 'failed',
            summary: message,
            changed: 0,
            skipped: 0,
            warnings: [],
            details: [],
            error: {
                code: code || 'EXECUTION_ERROR',
                message: message || 'Unknown ExtendScript error',
                technicalDetails: technicalDetails || ''
            }
        };
    }

    function makeSuccess(cmdId, summary, changed, skipped, warnings, details, data, extra) {
        var res = {
            id: cmdId || 'unknown',
            status: 'completed',
            summary: summary || 'Completed.',
            changed: typeof changed === 'number' ? changed : 0,
            skipped: typeof skipped === 'number' ? skipped : 0,
            warnings: warnings || [],
            details: details || []
        };
        if (data !== undefined) {
            res.data = data;
        }
        if (extra) {
            var k;
            for (k in extra) {
                if (extra.hasOwnProperty(k)) {
                    res[k] = extra[k];
                }
            }
        }
        return res;
    }

    function indexOfArray(arr, item) {
        if (!arr) return -1;
        var i;
        for (i = 0; i < arr.length; i++) {
            if (arr[i] === item) return i;
        }
        return -1;
    }

    function trimStr(s) {
        if (typeof s !== 'string') return '';
        return s.replace(/^\s+|\s+$/g, '');
    }

    function toLower(s) {
        return typeof s === 'string' ? s.toLowerCase() : '';
    }

    function matchesPattern(text, pattern, matchMode) {
        if (!pattern) return true;
        var t = toLower(String(text));
        var p = toLower(String(pattern));
        if (matchMode === 'exact') {
            return t === p;
        }
        if (matchMode === 'startsWith') {
            return t.indexOf(p) === 0;
        }
        return t.indexOf(p) !== -1;
    }

    function normalizeColor(input) {
        if (typeof input === 'string') {
            var hex = trimStr(input);
            if (hex.charAt(0) === '#') {
                hex = hex.substring(1);
            }
            if (hex.length === 3) {
                hex = hex.charAt(0) + hex.charAt(0) +
                      hex.charAt(1) + hex.charAt(1) +
                      hex.charAt(2) + hex.charAt(2);
            }
            if (hex.length !== 6) {
                throw new Error('Invalid hex color: ' + input);
            }
            var r = parseInt(hex.substring(0, 2), 16);
            var g = parseInt(hex.substring(2, 4), 16);
            var b = parseInt(hex.substring(4, 6), 16);
            if (!isFinite(r) || !isFinite(g) || !isFinite(b)) {
                throw new Error('Invalid hex color digits: ' + input);
            }
            return [r / 255, g / 255, b / 255];
        }
        if (MM_JSON.isArray(input) && input.length >= 3) {
            var c0 = Number(input[0]);
            var c1 = Number(input[1]);
            var c2 = Number(input[2]);
            if (!isFinite(c0) || !isFinite(c1) || !isFinite(c2)) {
                throw new Error('Color array values must be numbers');
            }
            if (c0 > 1 || c1 > 1 || c2 > 1) {
                return [clamp(c0 / 255, 0, 1), clamp(c1 / 255, 0, 1), clamp(c2 / 255, 0, 1)];
            }
            return [clamp(c0, 0, 1), clamp(c1, 0, 1), clamp(c2, 0, 1)];
        }
        throw new Error('Color must be a #RRGGBB hex string or [r, g, b] array');
    }

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function getLayerTypeName(layer) {
        try {
            if (layer instanceof TextLayer) return 'TextLayer';
            if (layer instanceof ShapeLayer) return 'ShapeLayer';
            if (layer instanceof CameraLayer) return 'CameraLayer';
            if (layer instanceof LightLayer) return 'LightLayer';
            if (layer.nullLayer) return 'NullLayer';
            if (layer instanceof AVLayer) return 'AVLayer';
        } catch (e) {}
        return 'Layer';
    }

    function isTextLayer(layer) {
        try {
            return (layer instanceof TextLayer) || (layer.property('ADBE Text Properties') !== null);
        } catch (e) {
            return false;
        }
    }

    function findPropertyByPath(layer, propPath) {
        if (!layer || !propPath) return null;
        var normalized = String(propPath);
        var parts = normalized.split('.');
        var current = layer;
        var i, part, nextProp;

        // Shortcut aliases for common AE property groups
        var aliases = {
            'Transform': 'ADBE Transform Group',
            'Position': 'ADBE Position',
            'Scale': 'ADBE Scale',
            'Rotation': 'ADBE Rotate Z',
            'Z Rotation': 'ADBE Rotate Z',
            'X Rotation': 'ADBE Rotate X',
            'Y Rotation': 'ADBE Rotate Y',
            'Opacity': 'ADBE Opacity',
            'Anchor Point': 'ADBE Anchor Point',
            'Effects': 'ADBE Effect Parade',
            'Masks': 'ADBE Mask Parade',
            'Text': 'ADBE Text Properties'
        };

        for (i = 0; i < parts.length; i++) {
            part = trimStr(parts[i]);
            if (!part) continue;
            nextProp = null;
            try {
                nextProp = current.property(part);
            } catch (e1) {}
            if (!nextProp && aliases[part]) {
                try {
                    nextProp = current.property(aliases[part]);
                } catch (e2) {}
            }
            // Fallback: iterate child properties case-insensitively
            if (!nextProp && current.numProperties) {
                var idx;
                var lowerPart = toLower(part);
                for (idx = 1; idx <= current.numProperties; idx++) {
                    var candidate = current.property(idx);
                    if (candidate && (toLower(candidate.name) === lowerPart || toLower(candidate.matchName) === lowerPart)) {
                        nextProp = candidate;
                        break;
                    }
                }
            }
            if (!nextProp) {
                return null;
            }
            current = nextProp;
        }
        return current;
    }

    function setPropertyValueSafe(prop, val, atTime) {
        if (atTime !== undefined && atTime !== null) {
            prop.setValueAtTime(Number(atTime), val);
            return 'keyframe_set';
        }
        if (prop.numKeys > 0) {
            return 'has_keyframes';
        }
        prop.setValue(val);
        return 'set';
    }

    function safeValueSnapshot(val) {
        if (val === null || val === undefined) return null;
        if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') return val;
        if (MM_JSON.isArray(val)) {
            var arr = [];
            var i;
            for (i = 0; i < val.length; i++) {
                arr.push(val[i]);
            }
            return arr;
        }
        return String(val);
    }

    function countDimensionsForEase(prop) {
        var vt = prop.propertyValueType;
        // Spatial properties (Position, Anchor Point, Motion Path) ALWAYS take a 1-element KeyframeEase array in AE
        if (vt === PropertyValueType.TwoD_SPATIAL || vt === PropertyValueType.ThreeD_SPATIAL) {
            return 1;
        }
        if (vt === PropertyValueType.TwoD) {
            return 2;
        }
        if (vt === PropertyValueType.ThreeD) {
            return 3;
        }
        if (vt === PropertyValueType.COLOR) {
            return 4;
        }
        return 1;
    }

    return {
        makeError: makeError,
        makeSuccess: makeSuccess,
        indexOfArray: indexOfArray,
        trimStr: trimStr,
        toLower: toLower,
        matchesPattern: matchesPattern,
        normalizeColor: normalizeColor,
        clamp: clamp,
        getLayerTypeName: getLayerTypeName,
        isTextLayer: isTextLayer,
        findPropertyByPath: findPropertyByPath,
        setPropertyValueSafe: setPropertyValueSafe,
        safeValueSnapshot: safeValueSnapshot,
        countDimensionsForEase: countDimensionsForEase
    };
})();
