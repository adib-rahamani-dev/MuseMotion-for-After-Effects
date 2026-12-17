'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const net = require('node:net');
const crypto = require('node:crypto');
const EventEmitter = require('node:events');

const { buildExtendScriptBundle } = require('../../scripts/build');

// Minimal 1x1 valid PNG bytes
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function createMockAeContext(tempRoot) {
  fs.mkdirSync(tempRoot, { recursive: true });

  class PropertyType {}
  PropertyType.PROPERTY = 1;
  PropertyType.INDEXED_GROUP = 2;
  PropertyType.NAMED_GROUP = 3;

  class PropertyValueType {}
  PropertyValueType.OneD = 1;
  PropertyValueType.TwoD = 2;
  PropertyValueType.TwoD_SPATIAL = 3;
  PropertyValueType.ThreeD = 4;
  PropertyValueType.ThreeD_SPATIAL = 5;
  PropertyValueType.COLOR = 6;

  class ParagraphJustification {}
  ParagraphJustification.LEFT_JUSTIFY = 'LEFT_JUSTIFY';
  ParagraphJustification.CENTER_JUSTIFY = 'CENTER_JUSTIFY';
  ParagraphJustification.RIGHT_JUSTIFY = 'RIGHT_JUSTIFY';
  ParagraphJustification.FULL_JUSTIFY_LASTLINE_LEFT = 'FULL_JUSTIFY_LASTLINE_LEFT';
  ParagraphJustification.FULL_JUSTIFY_LASTLINE_CENTER = 'FULL_JUSTIFY_LASTLINE_CENTER';
  ParagraphJustification.FULL_JUSTIFY_LASTLINE_RIGHT = 'FULL_JUSTIFY_LASTLINE_RIGHT';
  ParagraphJustification.FULL_JUSTIFY_LASTLINE_FULL = 'FULL_JUSTIFY_LASTLINE_FULL';

  class KeyframeInterpolationType {}
  KeyframeInterpolationType.BEZIER = 'BEZIER';

  class RQItemStatus {}
  RQItemStatus.QUEUED = 'QUEUED';
  RQItemStatus.DONE = 'DONE';

  class KeyframeEase {
    constructor(speed, influence) {
      this.speed = speed;
      this.influence = influence;
    }
  }

  class MockFile {
    constructor(p) {
      this.fsName = p;
      this.name = path.basename(p);
    }
    get exists() { return fs.existsSync(this.fsName); }
    get length() { return this.exists ? fs.statSync(this.fsName).size : 0; }
    get parent() { return new MockFolder(path.dirname(this.fsName)); }
    remove() {
      if (this.exists) fs.unlinkSync(this.fsName);
      return true;
    }
  }

  class MockFolder {
    constructor(p) { this.fsName = p; }
    get exists() { return fs.existsSync(this.fsName); }
    create() { fs.mkdirSync(this.fsName, { recursive: true }); return true; }
  }
  MockFolder.temp = new MockFolder(tempRoot);

  class MockProperty {
    constructor(name, matchName, initialValue, valueType = PropertyValueType.OneD) {
      this.name = name;
      this.matchName = matchName;
      this.propertyType = PropertyType.PROPERTY;
      this._value = initialValue;
      this.propertyValueType = valueType;
      this.canVaryOverTime = true;
      this.canSetExpression = true;
      this.expression = '';
      this.expressionEnabled = false;
      this._keys = [];
      this.propertyIndex = 1;
    }
    get value() {
      if (this._value && typeof this._value === 'object') {
        return JSON.parse(JSON.stringify(this._value));
      }
      return this._value;
    }
    setValue(v) { this._value = JSON.parse(JSON.stringify(v)); }
    get numKeys() { return this._keys.length; }
    valueAtTime(_t) { return this.value; }
    setValueAtTime(t, v) {
      const existing = this._keys.find((k) => Math.abs(k.time - t) < 0.0001);
      if (existing) {
        existing.value = JSON.parse(JSON.stringify(v));
      } else {
        this._keys.push({ time: t, value: JSON.parse(JSON.stringify(v)), easeIn: null, easeOut: null, interp: null });
        this._keys.sort((a, b) => a.time - b.time);
      }
    }
    nearestKeyIndex(t) {
      let best = 1;
      let bestDiff = Infinity;
      this._keys.forEach((k, idx) => {
        const d = Math.abs(k.time - t);
        if (d < bestDiff) { bestDiff = d; best = idx + 1; }
      });
      return best;
    }
    keyTime(idx) { return this._keys[idx - 1].time; }
    keyValue(idx) { return this._keys[idx - 1].value; }
    setValueAtKey(idx, v) { this._keys[idx - 1].value = JSON.parse(JSON.stringify(v)); }
    setInterpolationTypeAtKey(idx, iIn, iOut) { this._keys[idx - 1].interp = [iIn, iOut]; }
    setTemporalEaseAtKey(idx, eIn, eOut) { this._keys[idx - 1].easeIn = eIn; this._keys[idx - 1].easeOut = eOut; }
  }

  class MockPropertyGroup {
    constructor(name, matchName) {
      this.name = name;
      this.matchName = matchName;
      this._children = [];
    }
    get numProperties() { return this._children.length; }
    addChild(prop) {
      prop.propertyIndex = this._children.length + 1;
      this._children.push(prop);
      return prop;
    }
    canAddProperty(name) {
      return name !== 'INVALID_EFFECT_NAME';
    }
    addProperty(name) {
      const grp = new MockPropertyGroup(name, name);
      if (name === 'ADBE Gaussian Blur 2' || name === 'Gaussian Blur') {
        grp.addChild(new MockProperty('Blurriness', 'ADBE Gaussian Blur 2-0001', 0));
      }
      return this.addChild(grp);
    }
    property(key) {
      if (typeof key === 'number') return this._children[key - 1] || null;
      return this._children.find((c) => c.name === key || c.matchName === key) || null;
    }
  }

  class MarkerValue {
    constructor(comment) {
      this.comment = comment || '';
      this.duration = 0;
    }
  }

  class SolidSource {}

  class MockLayer {
    constructor(name, { locked = false, selected = false, enabled = true, hasAudio = false, audioEnabled = false, source = null, startTime = 0, inPoint = 0, outPoint = 10 } = {}) {
      this.name = name;
      this.locked = locked;
      this.selected = selected;
      this.enabled = enabled;
      this.shy = false;
      this.solo = false;
      this.hasAudio = hasAudio;
      this.audioEnabled = audioEnabled;
      this.source = source;
      this.inPoint = inPoint;
      this.outPoint = outPoint;
      this._startTime = startTime;
      this.threeDLayer = false;
      this.parent = null;
      this.index = 1;
      this._comp = null;

      this._rootProps = new MockPropertyGroup('Root', 'Root');
      const transform = new MockPropertyGroup('Transform', 'ADBE Transform Group');
      transform.addChild(new MockProperty('Anchor Point', 'ADBE Anchor Point', [0, 0], PropertyValueType.TwoD_SPATIAL));
      transform.addChild(new MockProperty('Position', 'ADBE Position', [960, 540], PropertyValueType.TwoD_SPATIAL));
      transform.addChild(new MockProperty('Scale', 'ADBE Scale', [100, 100], PropertyValueType.TwoD));
      transform.addChild(new MockProperty('Rotation', 'ADBE Rotate Z', 0, PropertyValueType.OneD));
      transform.addChild(new MockProperty('Opacity', 'ADBE Opacity', 100, PropertyValueType.OneD));
      this._rootProps.addChild(transform);
      this._rootProps.addChild(new MockPropertyGroup('Effects', 'ADBE Effect Parade'));
      this._rootProps.addChild(new MockPropertyGroup('Masks', 'ADBE Mask Parade'));
      this._rootProps.addChild(new MockProperty('Marker', 'ADBE Marker', null, PropertyValueType.OneD));

      const audioGrp = new MockPropertyGroup('Audio', 'ADBE Audio Group');
      const audioLvl = new MockProperty('Audio Levels', 'ADBE Audio Levels', [0, 0], PropertyValueType.TwoD);
      audioLvl.removeKey = function (kIdx) {
        if (this._keys && kIdx >= 1 && kIdx <= this._keys.length) {
          this._keys.splice(kIdx - 1, 1);
        }
      };
      audioGrp.addChild(audioLvl);
      this._rootProps.addChild(audioGrp);
    }
    get startTime() { return this._startTime; }
    set startTime(val) {
      const next = Number(val);
      const delta = next - this._startTime;
      this._startTime = next;
      this.inPoint += delta;
      this.outPoint += delta;
    }
    property(k) { return this._rootProps.property(k); }
    remove() {
      if (this._comp) {
        this._comp._layers = this._comp._layers.filter((l) => l !== this);
        this._comp._layers.forEach((item, i) => { item.index = i + 1; });
      }
    }
    moveToBeginning() {
      if (!this._comp) return;
      this._comp._layers = [this, ...this._comp._layers.filter((l) => l !== this)];
      this._comp._layers.forEach((item, i) => { item.index = i + 1; });
    }
    moveToEnd() {
      if (!this._comp) return;
      this._comp._layers = [...this._comp._layers.filter((l) => l !== this), this];
      this._comp._layers.forEach((item, i) => { item.index = i + 1; });
    }
    moveBefore(other) {
      if (!this._comp || !other || other === this) return;
      const arr = this._comp._layers.filter((l) => l !== this);
      const pos = arr.indexOf(other);
      arr.splice(pos >= 0 ? pos : 0, 0, this);
      this._comp._layers = arr;
      this._comp._layers.forEach((item, i) => { item.index = i + 1; });
    }
    moveAfter(other) {
      if (!this._comp || !other || other === this) return;
      const arr = this._comp._layers.filter((l) => l !== this);
      const pos = arr.indexOf(other);
      arr.splice(pos >= 0 ? pos + 1 : arr.length, 0, this);
      this._comp._layers = arr;
      this._comp._layers.forEach((item, i) => { item.index = i + 1; });
    }
    duplicate() {
      const clone = new AVLayer(this.name + ' 2', {
        enabled: this.enabled,
        hasAudio: this.hasAudio,
        audioEnabled: this.audioEnabled,
        source: this.source,
        startTime: this.startTime,
        inPoint: this.inPoint,
        outPoint: this.outPoint
      });
      const srcLvl = this.property('ADBE Audio Group').property('ADBE Audio Levels');
      const dstLvl = clone.property('ADBE Audio Group').property('ADBE Audio Levels');
      if (srcLvl && dstLvl) {
        dstLvl.setValue(Array.isArray(srcLvl.value) ? [...srcLvl.value] : srcLvl.value);
      }
      this._comp._addLayer(clone);
      return clone;
    }
  }

  class AVLayer extends MockLayer {}
  class ShapeLayer extends MockLayer {}
  class CameraLayer extends MockLayer {}
  class LightLayer extends MockLayer {}

  class TextLayer extends MockLayer {
    constructor(name, textDocOpts = {}, layerOpts = {}) {
      super(name, layerOpts);
      const td = {
        text: textDocOpts.text || 'Sample Text',
        font: textDocOpts.font || 'ArialMT',
        fontFamily: textDocOpts.fontFamily || 'Arial',
        fontStyle: textDocOpts.fontStyle || 'Regular',
        fontSize: textDocOpts.fontSize || 48,
        applyFill: true,
        fillColor: textDocOpts.fillColor || [1, 1, 1],
        justification: ParagraphJustification.LEFT_JUSTIFY,
        tracking: 0,
        leading: 54,
        autoLeading: false
      };
      const textGrp = new MockPropertyGroup('Text', 'ADBE Text Properties');
      const tdProp = new MockProperty('Source Text', 'ADBE Text Document', td);
      textGrp.addChild(tdProp);
      this._rootProps.addChild(textGrp);
    }
  }

  class CompItem {
    constructor(id, name, width = 1920, height = 1080, duration = 10, frameRate = 30) {
      this.id = id;
      this.name = name;
      this.width = width;
      this.height = height;
      this.pixelAspect = 1;
      this.duration = duration;
      this.frameRate = frameRate;
      this.time = 1.5;
      this.workAreaStart = 0;
      this.workAreaDuration = duration;
      this.displayStartTime = 0;
      this.bgColor = [0, 0, 0];
      this.markerProperty = new MockProperty('Marker', 'ADBE Marker', null, PropertyValueType.OneD);
      this._layers = [];
      this.layers = {
        add: (item) => {
          const dur = (item && item.duration > 0) ? Math.min(this.duration, item.duration) : this.duration;
          const l = new AVLayer(item ? item.name : 'Added Layer', {
            hasAudio: Boolean(item && item.hasAudio),
            audioEnabled: Boolean(item && item.hasAudio),
            source: item || null,
            startTime: 0,
            inPoint: 0,
            outPoint: dur
          });
          this._addLayer(l);
          return l;
        },
        addText: (txt) => {
          const l = new TextLayer(txt, { text: txt }, { outPoint: this.duration });
          this._addLayer(l);
          return l;
        },
        addSolid: (color, solidName) => {
          const l = new AVLayer(solidName, { outPoint: this.duration });
          this._addLayer(l);
          return l;
        },
        addShape: () => {
          const l = new ShapeLayer('Shape Layer', { outPoint: this.duration });
          this._addLayer(l);
          return l;
        },
        precompose: (indices, preName) => {
          const newComp = new CompItem(900 + project._items.length, preName, this.width, this.height, this.duration, this.frameRate);
          project._items.push(newComp);
          return newComp;
        }
      };
    }
    openInViewer() {
      project.activeItem = this;
      return true;
    }
    _addLayer(l) {
      l._comp = this;
      this._layers.push(l);
      this._layers.forEach((item, i) => { item.index = i + 1; });
    }
    get numLayers() { return this._layers.length; }
    layer(idx) { return this._layers[idx - 1]; }
    get selectedLayers() { return this._layers.filter((l) => l.selected); }
    saveFrameToPng(_time, fileObj) {
      fs.writeFileSync(fileObj.fsName, VALID_PNG_BYTES);
    }
  }

  class FolderItem {
    constructor(id, name) {
      this.id = id;
      this.name = name || 'Folder';
    }
  }

  class FootageItem {
    constructor(id, name, { hasAudio = false, hasVideo = false, duration = 0, sampleRate = 48000, fileName = null, isSolid = false } = {}) {
      this.id = id;
      this.name = name;
      this.hasAudio = hasAudio;
      this.hasVideo = hasVideo;
      this.duration = duration;
      this.file = fileName ? new MockFile(path.join(tempRoot, fileName)) : null;
      this.mainSource = isSolid
        ? new SolidSource()
        : { sampleRate: hasAudio ? sampleRate : null, file: this.file };
    }
  }

  const undoStack = [];
  let currentUndoGroup = null;

  const compMain = new CompItem(101, 'Main Comp');
  compMain._addLayer(new TextLayer('Headline', { text: 'سلام دنیا', font: 'ArialMT' }, { selected: true }));
  compMain._addLayer(new TextLayer('Subtitle', { text: 'Motion Design', font: 'Roboto-Regular' }, { selected: false }));
  compMain._addLayer(new TextLayer('Locked Legal', { text: 'Copyright', font: 'ArialMT' }, { locked: true, selected: true }));

  const compSecondary = new CompItem(102, 'Outro Comp');
  compSecondary._addLayer(new TextLayer('CTA Title', { text: 'Subscribe', font: 'Roboto-Bold' }, { selected: false }));

  const renderQueueItems = [];
  const project = {
    file: new MockFile(path.join(tempRoot, 'SampleProject.aep')),
    dirty: false,
    bitsPerChannel: 8,
    activeItem: compMain,
    _items: [compMain, compSecondary],
    get numItems() { return this._items.length; },
    item(i) { return this._items[i - 1]; },
    save(fileObj) {
      if (fileObj) this.file = fileObj;
      fs.writeFileSync(this.file.fsName, 'MOCK_AEP_DATA');
    },
    renderQueue: {
      get numItems() { return renderQueueItems.length; },
      item(i) { return renderQueueItems[i - 1]; },
      items: {
        add(comp) {
          const om = { file: null, applyTemplate() {} };
          const rqItem = {
            comp,
            status: RQItemStatus.QUEUED,
            outputModule() { return om; },
            applyTemplate() {},
            remove() {
              const idx = renderQueueItems.indexOf(rqItem);
              if (idx >= 0) renderQueueItems.splice(idx, 1);
            }
          };
          renderQueueItems.push(rqItem);
          return rqItem;
        }
      },
      render() {
        renderQueueItems.forEach((it) => { it.status = RQItemStatus.DONE; });
      }
    }
  };

  function snapshotProjectState() {
    const fonts = {};
    const compLayers = new Map();
    for (const c of project._items) {
      if (!(c instanceof CompItem)) continue;
      compLayers.set(c, [...c._layers]);
      for (const l of c._layers) {
        if (l instanceof TextLayer) {
          fonts[`${c.name}:${l.name}`] = l.property('ADBE Text Properties').property('ADBE Text Document').value.font;
        }
      }
    }
    return { fonts, compLayers };
  }

  function restoreProjectState(snap) {
    for (const [comp, layers] of snap.compLayers.entries()) {
      comp._layers = [...layers];
      comp._layers.forEach((l, i) => { l.index = i + 1; });
    }
    for (const c of project._items) {
      if (!(c instanceof CompItem)) continue;
      for (const l of c._layers) {
        if (l instanceof TextLayer) {
          const key = `${c.name}:${l.name}`;
          if (snap.fonts[key] !== undefined) {
            const prop = l.property('ADBE Text Properties').property('ADBE Text Document');
            const td = prop.value;
            td.font = snap.fonts[key];
            prop.setValue(td);
          }
        }
      }
    }
  }

  const app = {
    version: '24.5.0',
    effects: [
      { displayName: 'Gaussian Blur', matchName: 'ADBE Gaussian Blur 2', category: 'Blur & Sharpen' },
      { displayName: 'Deep Glow', matchName: 'tc Deep Glow', category: 'Plugin Everything' },
      { displayName: 'S_Glow', matchName: 'S_Glow', category: 'Sapphire Lighting' }
    ],
    project,
    beginUndoGroup(name) {
      currentUndoGroup = { name, beforeState: snapshotProjectState(), closed: false };
    },
    endUndoGroup() {
      if (currentUndoGroup) {
        currentUndoGroup.closed = true;
        undoStack.push(currentUndoGroup);
        currentUndoGroup = null;
      }
    },
    undoLastGroup() {
      const grp = undoStack.pop();
      if (!grp) return false;
      restoreProjectState(grp.beforeState);
      return true;
    }
  };

  const sandbox = {
    app,
    CompItem,
    TextLayer,
    AVLayer,
    ShapeLayer,
    CameraLayer,
    LightLayer,
    FolderItem,
    FootageItem,
    SolidSource,
    MarkerValue,
    File: MockFile,
    Folder: MockFolder,
    PropertyType,
    PropertyValueType,
    ParagraphJustification,
    KeyframeInterpolationType,
    KeyframeEase,
    RQItemStatus,
    timeToCurrentFormat: (t, fps) => `00:00:${String(Math.floor(t)).padStart(2, '0')}:${String(Math.round((t % 1) * fps)).padStart(2, '0')}`,
    $: { sleep: () => {} },
    isFinite,
    parseInt,
    Number,
    String,
    Boolean,
    Math,
    Date,
    Object,
    Array,
    Error
  };

  const bundleFile = buildExtendScriptBundle();
  const jsxCode = fs.readFileSync(bundleFile, 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(jsxCode, sandbox);

  return {
    sandbox,
    app,
    undoStack,
    classes: { CompItem, TextLayer, AVLayer, FootageItem, FolderItem },
    execute(cmd) {
      const raw = sandbox.MuseMotion_Execute(JSON.stringify(cmd));
      return JSON.parse(raw);
    },
    getProjectSummary() {
      return JSON.parse(sandbox.MuseMotion_GetProjectSummary());
    }
  };
}

class MockCepWsClient extends EventEmitter {
  constructor(url, { token, aeHost }) {
    super();
    this.url = url;
    this.token = token;
    this.aeHost = aeHost;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.connected = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const u = new URL(this.url);
      const wsKey = crypto.randomBytes(16).toString('base64');
      const socket = net.createConnection({ host: u.hostname, port: Number(u.port) }, () => {
        socket.write([
          `GET ${u.pathname} HTTP/1.1`,
          `Host: ${u.host}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${wsKey}`,
          'Sec-WebSocket-Version: 13',
          '',
          ''
        ].join('\r\n'));
      });
      this.socket = socket;

      let upgraded = false;
      let settled = false;
      const onError = (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      const onDisconnectBeforeWelcome = () => {
        if (!settled) {
          settled = true;
          reject(new Error('WebSocket closed before welcome'));
        }
      };
      socket.once('error', onError);
      this.once('disconnected', onDisconnectBeforeWelcome);

      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!upgraded) {
          const idx = this.buffer.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const headerText = this.buffer.subarray(0, idx).toString('utf8');
          this.buffer = this.buffer.subarray(idx + 4);
          if (!headerText.startsWith('HTTP/1.1 101')) {
            socket.destroy();
            if (!settled) {
              settled = true;
              reject(new Error(`WS handshake failed: ${headerText.split('\r\n')[0]}`));
            }
            return;
          }
          upgraded = true;
          socket.removeListener('error', onError);
          socket.on('error', () => {});
          this.sendJson({
            type: 'auth',
            token: this.token,
            aeVersion: '24.5.0',
            platform: 'test-win',
            projectSummary: this.aeHost ? this.aeHost.getProjectSummary() : null
          });
          this._drainFrames();
        } else {
          this._drainFrames();
        }
      });

      this.once('welcome', (msg) => {
        this.connected = true;
        this.removeListener('disconnected', onDisconnectBeforeWelcome);
        if (!settled) {
          settled = true;
          resolve(msg);
        }
      });

      socket.on('close', () => {
        this.connected = false;
        this.emit('disconnected');
      });
    });
  }

  sendJson(obj) {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    const mask = crypto.randomBytes(4);
    let header;
    if (payload.length < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x81;
      header[1] = 0x80 | payload.length;
    } else if (payload.length < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x81;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  _drainFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        off = 10;
      }
      if (this.buffer.length < off + len) return;
      const payload = this.buffer.subarray(off, off + len);
      this.buffer = this.buffer.subarray(off + len);

      if (opcode === 0x8) {
        this.socket.end();
        return;
      }
      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        this._handleServerMsg(msg);
      }
    }
  }

  _handleServerMsg(msg) {
    if (msg.type === 'welcome') {
      this.emit('welcome', msg);
      return;
    }
    if (msg.type === 'approval_required') {
      this.emit('approval_required', msg.command);
      return;
    }
    if (msg.type === 'execute_command' && msg.command && this.aeHost) {
      const cmd = msg.command;
      this.sendJson({ type: 'command_ack', id: cmd.id });
      const result = this.aeHost.execute(cmd);
      let frameBase64 = null;
      if (cmd.tool === 'capture_current_frame' && result.status === 'completed' && result.data && result.data.tempFilePath) {
        frameBase64 = fs.readFileSync(result.data.tempFilePath).toString('base64');
        fs.unlinkSync(result.data.tempFilePath);
      }
      this.sendJson({ type: 'command_result', id: cmd.id, result, frameBase64 });
      return;
    }
    this.emit('message', msg);
  }

  close() {
    if (this.socket && !this.socket.destroyed) {
      try {
        const mask = crypto.randomBytes(4);
        const header = Buffer.from([0x88, 0x80, mask[0], mask[1], mask[2], mask[3]]);
        this.socket.write(header);
      } catch (_err) {}
      this.socket.end();
    }
  }
}

module.exports = {
  createMockAeContext,
  MockCepWsClient,
  VALID_PNG_BYTES
};
