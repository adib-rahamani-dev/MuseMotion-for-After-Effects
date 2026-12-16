/*
 * MuseMotion ES3 JSON Serializer & Parser for Adobe After Effects ExtendScript
 * Pure ECMAScript 3 compatible (no ES5+ globals assumed).
 */

var MM_JSON = (function () {
    function escapeString(str) {
        var out = '"';
        var i, ch, code;
        for (i = 0; i < str.length; i++) {
            ch = str.charAt(i);
            if (ch === '"') {
                out += '\\"';
            } else if (ch === '\\') {
                out += '\\\\';
            } else if (ch === '\b') {
                out += '\\b';
            } else if (ch === '\f') {
                out += '\\f';
            } else if (ch === '\n') {
                out += '\\n';
            } else if (ch === '\r') {
                out += '\\r';
            } else if (ch === '\t') {
                out += '\\t';
            } else {
                code = str.charCodeAt(i);
                if (code < 32) {
                    var hex = code.toString(16);
                    while (hex.length < 4) {
                        hex = '0' + hex;
                    }
                    out += '\\u' + hex;
                } else {
                    out += ch;
                }
            }
        }
        return out + '"';
    }

    function isArray(val) {
        return Object.prototype.toString.call(val) === '[object Array]';
    }

    function stringify(value) {
        if (value === null || value === undefined) {
            return 'null';
        }
        var t = typeof value;
        if (t === 'boolean') {
            return value ? 'true' : 'false';
        }
        if (t === 'number') {
            return isFinite(value) ? String(value) : 'null';
        }
        if (t === 'string') {
            return escapeString(value);
        }
        if (isArray(value)) {
            var arrParts = [];
            var i;
            for (i = 0; i < value.length; i++) {
                arrParts.push(stringify(value[i]));
            }
            return '[' + arrParts.join(',') + ']';
        }
        if (t === 'object') {
            var objParts = [];
            var k;
            for (k in value) {
                if (value.hasOwnProperty(k) && value[k] !== undefined && typeof value[k] !== 'function') {
                    objParts.push(escapeString(String(k)) + ':' + stringify(value[k]));
                }
            }
            return '{' + objParts.join(',') + '}';
        }
        return 'null';
    }

    function parse(text) {
        if (typeof text !== 'string') {
            throw new Error('MM_JSON.parse requires a string');
        }
        var at = 0;
        var ch = ' ';

        function error(m) {
            throw new Error('JSON syntax error at ' + at + ': ' + m);
        }

        function next(c) {
            if (c && c !== ch) {
                error("Expected '" + c + "' instead of '" + ch + "'");
            }
            ch = text.charAt(at);
            at += 1;
            return ch;
        }

        function white() {
            while (ch && ch <= ' ') {
                next();
            }
        }

        function str() {
            var hex, i, string = '', uffff;
            if (ch === '"') {
                while (next()) {
                    if (ch === '"') {
                        next();
                        return string;
                    }
                    if (ch === '\\') {
                        next();
                        if (ch === 'u') {
                            uffff = 0;
                            for (i = 0; i < 4; i += 1) {
                                hex = parseInt(next(), 16);
                                if (!isFinite(hex)) {
                                    break;
                                }
                                uffff = uffff * 16 + hex;
                            }
                            string += String.fromCharCode(uffff);
                        } else if (ch === '"') {
                            string += '"';
                        } else if (ch === '\\') {
                            string += '\\';
                        } else if (ch === '/') {
                            string += '/';
                        } else if (ch === 'b') {
                            string += '\b';
                        } else if (ch === 'f') {
                            string += '\f';
                        } else if (ch === 'n') {
                            string += '\n';
                        } else if (ch === 'r') {
                            string += '\r';
                        } else if (ch === 't') {
                            string += '\t';
                        } else {
                            string += ch;
                        }
                    } else {
                        string += ch;
                    }
                }
            }
            error('Bad string');
        }

        function num() {
            var number, string = '';
            if (ch === '-') {
                string = '-';
                next('-');
            }
            while (ch >= '0' && ch <= '9') {
                string += ch;
                next();
            }
            if (ch === '.') {
                string += '.';
                while (next() && ch >= '0' && ch <= '9') {
                    string += ch;
                }
            }
            if (ch === 'e' || ch === 'E') {
                string += ch;
                next();
                if (ch === '-' || ch === '+') {
                    string += ch;
                    next();
                }
                while (ch >= '0' && ch <= '9') {
                    string += ch;
                    next();
                }
            }
            number = +string;
            if (!isFinite(number)) {
                error('Bad number');
            }
            return number;
        }

        function word() {
            if (ch === 't') {
                next('t'); next('r'); next('u'); next('e');
                return true;
            }
            if (ch === 'f') {
                next('f'); next('a'); next('l'); next('s'); next('e');
                return false;
            }
            if (ch === 'n') {
                next('n'); next('u'); next('l'); next('l');
                return null;
            }
            error("Unexpected '" + ch + "'");
        }

        var value;

        function arr() {
            var array = [];
            if (ch === '[') {
                next('[');
                white();
                if (ch === ']') {
                    next(']');
                    return array;
                }
                while (ch) {
                    array.push(value());
                    white();
                    if (ch === ']') {
                        next(']');
                        return array;
                    }
                    next(',');
                    white();
                }
            }
            error('Bad array');
        }

        function obj() {
            var key, object = {};
            if (ch === '{') {
                next('{');
                white();
                if (ch === '}') {
                    next('}');
                    return object;
                }
                while (ch) {
                    key = str();
                    white();
                    next(':');
                    object[key] = value();
                    white();
                    if (ch === '}') {
                        next('}');
                        return object;
                    }
                    next(',');
                    white();
                }
            }
            error('Bad object');
        }

        value = function () {
            white();
            if (ch === '{') return obj();
            if (ch === '[') return arr();
            if (ch === '"') return str();
            if (ch === '-' || (ch >= '0' && ch <= '9')) return num();
            return word();
        };

        var result = value();
        white();
        if (ch) {
            error('Trailing characters');
        }
        return result;
    }

    return {
        stringify: stringify,
        parse: parse,
        isArray: isArray
    };
})();
