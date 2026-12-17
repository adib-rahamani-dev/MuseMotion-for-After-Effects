'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { createMockAeContext } = require('./helpers/mock-ae-host');
const { validateCommandRequest } = require('../shared/tool-catalog');

/**
 * Build an isolated mock copy of the 41.63-second 1080x1920 Yalda project
 * matching Section 7's exact Audio Acceptance Test specification.
 */
function createYaldaIsolatedContext(tempRoot) {
  const ctx = createMockAeContext(tempRoot);
  const { CompItem, TextLayer, AVLayer, FootageItem } = ctx.classes;
  const project = ctx.app.project;

  const yaldaComp = new CompItem(501, '3_yalda_rough_cut_hq', 1080, 1920, 41.63, 30);

  // Project footage assets (existing audio + video)
  const assetBassRiser = new FootageItem(601, 'Bass Riser.wav', { hasAudio: true, duration: 4.5, fileName: 'Bass Riser.wav' });
  const assetGearwheel = new FootageItem(602, 'Gearwheel.wav', { hasAudio: true, duration: 6.0, fileName: 'Gearwheel.wav' });
  const assetTrack8 = new FootageItem(603, '8.mp3', { hasAudio: true, duration: 22.4, fileName: '8.mp3' });
  const assetBassSharp = new FootageItem(604, 'Bass Sharp Detail Riser.wav', { hasAudio: true, duration: 0.97, fileName: 'Bass Sharp Detail Riser.wav' });
  const assetSparkle = new FootageItem(605, 'Soft Sparkle Chime.wav', { hasAudio: true, duration: 1.4, fileName: 'Soft Sparkle Chime.wav' });
  const assetWhoosh = new FootageItem(606, 'Soft Cinematic Whoosh Riser.wav', { hasAudio: true, duration: 1.8, fileName: 'Soft Cinematic Whoosh Riser.wav' });
  const assetVideo = new FootageItem(607, 'yalda_footage.mp4', { hasAudio: false, hasVideo: true, duration: 41.63, fileName: 'yalda_footage.mp4' });

  project._items.push(
    yaldaComp,
    assetBassRiser,
    assetGearwheel,
    assetTrack8,
    assetBassSharp,
    assetSparkle,
    assetWhoosh,
    assetVideo
  );

  // Existing layers covering 0..22.5s (must NOT be moved or altered)
  yaldaComp._addLayer(new TextLayer('Yalda Title', { text: 'شب یلدا مبارک', font: 'Vazirmatn-Bold', fontSize: 82 }, { startTime: 0, inPoint: 0, outPoint: 41.63 }));
  yaldaComp._addLayer(new AVLayer('Bass Riser', { hasAudio: true, audioEnabled: true, source: assetBassRiser, startTime: 2.0, inPoint: 2.0, outPoint: 6.5 }));
  yaldaComp._addLayer(new AVLayer('Gearwheel', { hasAudio: true, audioEnabled: true, source: assetGearwheel, startTime: 8.0, inPoint: 8.0, outPoint: 14.0 }));
  yaldaComp._addLayer(new AVLayer('8.mp3', { hasAudio: true, audioEnabled: true, source: assetTrack8, startTime: 0.0, inPoint: 0.0, outPoint: 22.4 }));
  yaldaComp._addLayer(new AVLayer('Bass Sharp Detail Riser', { hasAudio: true, audioEnabled: true, source: assetBassSharp, startTime: 16.0, inPoint: 16.0, outPoint: 16.97 }));

  // Switch active item to the isolated Yalda test comp
  project.activeItem = yaldaComp;
  return { ctx, yaldaComp };
}

describe('MuseMotion Complete Audio & After Effects Toolset (Section 7)', () => {
  it('Yalda 41.63s Audio Acceptance Test: lists audio assets, places exact timed SFX, preserves <22.5s layers, never creates new comp, and cleanly undoes', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-yalda-audio-'));
    try {
      const { ctx, yaldaComp } = createYaldaIsolatedContext(tmp);
      const initialCompCount = ctx.app.project._items.filter((i) => i instanceof ctx.classes.CompItem).length;
      const baselineExisting = yaldaComp._layers.map((l) => ({
        name: l.name,
        startTime: l.startTime,
        inPoint: l.inPoint,
        outPoint: l.outPoint
      }));

      // 1. List project audio assets reliably
      const listRes = ctx.execute({
        id: 'aud-1',
        tool: 'list_project_assets',
        arguments: { type: 'audio', audioOnly: true }
      });
      assert.equal(listRes.status, 'completed');
      assert.equal(listRes.data.assets.length, 6);
      assert.ok(listRes.data.assets.some((a) => a.name === 'Soft Sparkle Chime.wav'));
      assert.ok(listRes.data.assets.some((a) => a.name === 'Soft Cinematic Whoosh Riser.wav'));
      assert.ok(!listRes.data.assets.some((a) => a.name === 'yalda_footage.mp4'));

      // 2. Dry Run duplicate_layer_at_time before executing
      const dryDup = ctx.execute({
        id: 'aud-2-dry',
        tool: 'duplicate_layer_at_time',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          layerName: 'Bass Sharp Detail Riser',
          startTime: 23.65,
          inPoint: 23.65,
          outPoint: 24.62,
          newName: 'MUSE TEST SFX - Yalda reveal riser',
          audioLevelsDb: -18,
          dryRun: true
        }
      });
      assert.equal(dryDup.status, 'completed');
      assert.equal(dryDup.dryRun, true);
      assert.equal(dryDup.plannedChanges, 1);
      assert.equal(yaldaComp.numLayers, 5); // Untouched during dryRun

      // 3. Duplicate Bass Sharp Detail Riser at 23.65-24.62s, -18 dB, exact required name
      const dupRes = ctx.execute({
        id: 'aud-2',
        tool: 'duplicate_layer_at_time',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          layerName: 'Bass Sharp Detail Riser',
          startTime: 23.65,
          inPoint: 23.65,
          outPoint: 24.62,
          newName: 'MUSE TEST SFX - Yalda reveal riser',
          audioLevelsDb: -18
        }
      });
      assert.equal(dupRes.status, 'completed');
      assert.equal(dupRes.data.compName, '3_yalda_rough_cut_hq');
      assert.equal(dupRes.data.newLayerName, 'MUSE TEST SFX - Yalda reveal riser');
      assert.equal(dupRes.data.inPoint, 23.65);
      assert.equal(dupRes.data.outPoint, 24.62);
      assert.deepEqual(dupRes.data.audioLevelsDb, [-18, -18]);

      // 4. Add soft sparkle/chime at ~24.44s, -24 dB with smooth fade-out
      const sparkleRes = ctx.execute({
        id: 'aud-3',
        tool: 'add_audio_layer',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          assetName: 'Soft Sparkle Chime.wav',
          name: 'MUSE TEST SFX - Sparkle chime',
          startTime: 24.44,
          audioLevelsDb: -24,
          fadeInSec: 0.08,
          fadeOutSec: 0.35
        }
      });
      assert.equal(sparkleRes.status, 'completed');
      assert.equal(sparkleRes.data.compName, '3_yalda_rough_cut_hq');
      assert.equal(sparkleRes.data.layerName, 'MUSE TEST SFX - Sparkle chime');
      assert.equal(sparkleRes.data.sourceName, 'Soft Sparkle Chime.wav');
      assert.equal(sparkleRes.data.startTime, 24.44);
      assert.ok(sparkleRes.data.fadeKeyframes.length >= 3);

      // 5. Add soft whoosh/riser at ~32.00s, -20 dB
      const whooshRes = ctx.execute({
        id: 'aud-4',
        tool: 'add_audio_layer',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          assetName: 'Soft Cinematic Whoosh Riser.wav',
          name: 'MUSE TEST SFX - Soft whoosh',
          startTime: 32.00,
          audioLevelsDb: -20
        }
      });
      assert.equal(whooshRes.status, 'completed');
      assert.equal(whooshRes.data.layerName, 'MUSE TEST SFX - Soft whoosh');
      assert.equal(whooshRes.data.startTime, 32.0);
      assert.deepEqual(whooshRes.data.audioLevelsDb, [-20, -20]);

      // 6. Verify missing sound asset is reported cleanly (never invented or substituted)
      const missingRes = ctx.execute({
        id: 'aud-5',
        tool: 'add_audio_layer',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          assetName: 'Nonexistent Thunder Boom.wav',
          startTime: 35.0
        }
      });
      assert.equal(missingRes.status, 'failed');
      assert.equal(missingRes.error.code, 'ASSET_NOT_FOUND');

      // 7. Verify NO new composition was created
      const afterCompCount = ctx.app.project._items.filter((i) => i instanceof ctx.classes.CompItem).length;
      assert.equal(afterCompCount, initialCompCount);

      // 8. Verify NO new effects were added before 22.5s, and NO existing layer moved or changed
      assert.equal(yaldaComp.numLayers, 8);
      for (const orig of baselineExisting) {
        const layer = yaldaComp._layers.find((l) => l.name === orig.name);
        assert.ok(layer, `Existing layer "${orig.name}" must still exist`);
        assert.equal(layer.startTime, orig.startTime);
        assert.equal(layer.inPoint, orig.inPoint);
        assert.equal(layer.outPoint, orig.outPoint);
      }
      const addedLayers = yaldaComp._layers.slice(5);
      for (const added of addedLayers) {
        assert.ok(added.inPoint >= 22.5, `Added SFX "${added.name}" must be >= 22.5s, got ${added.inPoint}`);
      }

      // 9. Inspect audio layer info cleanly (both static dB and keyframed fade layer!)
      const infoRes = ctx.execute({
        id: 'aud-6',
        tool: 'get_audio_layer_info',
        arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'MUSE TEST SFX - Yalda reveal riser' }
      });
      assert.equal(infoRes.status, 'completed');
      assert.equal(infoRes.data.sourceName, 'Bass Sharp Detail Riser.wav');
      assert.equal(infoRes.data.inPoint, 23.65);
      assert.equal(infoRes.data.outPoint, 24.62);
      assert.deepEqual(infoRes.data.audioLevelsDb, [-18, -18]);

      const sparkleInfo = ctx.execute({
        id: 'aud-7',
        tool: 'get_audio_layer_info',
        arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'MUSE TEST SFX - Sparkle chime' }
      });
      assert.equal(sparkleInfo.status, 'completed');
      assert.ok(sparkleInfo.data.keyframes.length >= 3);

      // 10. Verify Undo cleanly removes the last added audio layer
      assert.equal(ctx.app.undoLastGroup(), true);
      assert.equal(yaldaComp.numLayers, 7);
      assert.equal(yaldaComp._layers.some((l) => l.name === 'MUSE TEST SFX - Soft whoosh'), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Supports set_layer_timing, set_audio_levels with Easy Ease fades, timeline markers, layer reorder/flags, and delete_layer', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-ae-tools-'));
    try {
      const { ctx, yaldaComp } = createYaldaIsolatedContext(tmp);

      // set_layer_timing
      const timingRes = ctx.execute({
        id: 't1',
        tool: 'set_layer_timing',
        arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Bass Riser', startTime: 3.0, inPoint: 3.25, outPoint: 7.0 }
      });
      assert.equal(timingRes.status, 'completed');
      assert.equal(timingRes.data.after.startTime, 3.0);
      assert.equal(timingRes.data.after.inPoint, 3.25);
      assert.equal(timingRes.data.after.outPoint, 7.0);

      // set_audio_levels with fade-in & fade-out keyframes
      const fadeRes = ctx.execute({
        id: 't2',
        tool: 'set_audio_levels',
        arguments: {
          compName: '3_yalda_rough_cut_hq',
          layerName: 'Bass Riser',
          levelsDb: -12,
          fadeInSec: 0.4,
          fadeOutSec: 0.6,
          fadeFloorDb: -48,
          clearExistingKeyframes: true
        }
      });
      assert.equal(fadeRes.status, 'completed');
      assert.equal(fadeRes.data.keyframesWritten.length, 4);
      assert.equal(fadeRes.data.numKeys, 4);

      // set_current_time + set_work_area + add_marker + list_markers
      assert.equal(ctx.execute({ id: 't3', tool: 'set_current_time', arguments: { compName: '3_yalda_rough_cut_hq', time: 24.44 } }).status, 'completed');
      assert.equal(yaldaComp.time, 24.44);

      assert.equal(ctx.execute({ id: 't4', tool: 'set_work_area', arguments: { compName: '3_yalda_rough_cut_hq', start: 22.5, duration: 12.0 } }).status, 'completed');
      assert.equal(yaldaComp.workAreaStart, 22.5);
      assert.equal(yaldaComp.workAreaDuration, 12.0);

      assert.equal(ctx.execute({ id: 't5', tool: 'add_marker', arguments: { compName: '3_yalda_rough_cut_hq', time: 24.44, comment: 'Yalda Reveal Hit' } }).status, 'completed');
      const markers = ctx.execute({ id: 't6', tool: 'list_markers', arguments: { compName: '3_yalda_rough_cut_hq' } });
      assert.equal(markers.status, 'completed');
      assert.equal(markers.data.markers.length, 1);
      assert.equal(markers.data.markers[0].comment, 'Yalda Reveal Hit');

      // reorder_layer + solo/shy/lock + delete_layer
      const reorderRes = ctx.execute({ id: 't7', tool: 'reorder_layer', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', position: 'beginning' } });
      assert.equal(reorderRes.status, 'completed');
      assert.equal(yaldaComp.layer(1).name, 'Gearwheel');

      assert.equal(ctx.execute({ id: 't8', tool: 'set_layer_solo', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', solo: true } }).status, 'completed');
      assert.equal(yaldaComp.layer(1).solo, true);
      assert.equal(ctx.execute({ id: 't9', tool: 'set_layer_shy', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', shy: true } }).status, 'completed');
      assert.equal(yaldaComp.layer(1).shy, true);
      assert.equal(ctx.execute({ id: 't10', tool: 'set_layer_lock', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', locked: true } }).status, 'completed');
      assert.equal(yaldaComp.layer(1).locked, true);
      assert.equal(ctx.execute({ id: 't11', tool: 'set_layer_lock', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', locked: false } }).status, 'completed');

      const delDry = ctx.execute({ id: 't12-dry', tool: 'delete_layer', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel', dryRun: true } });
      assert.equal(delDry.dryRun, true);
      assert.equal(yaldaComp.numLayers, 5);

      const delReal = ctx.execute({ id: 't12', tool: 'delete_layer', arguments: { compName: '3_yalda_rough_cut_hq', layerName: 'Gearwheel' } });
      assert.equal(delReal.status, 'completed');
      assert.equal(yaldaComp.numLayers, 4);

      // open_composition
      const openMain = ctx.execute({ id: 't13', tool: 'open_composition', arguments: { compName: 'Main Comp' } });
      assert.equal(openMain.status, 'completed');
      assert.equal(ctx.app.project.activeItem.name, 'Main Comp');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Enforces expression safety, safe expression templates, checkpoint save, and no silent file overwrite', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-safe-ae-'));
    try {
      const ctx = createMockAeContext(tmp);

      // 1. Schema layer blocks dangerous expression payloads & requires approval for custom add_expression
      const evilExpr = validateCommandRequest({
        tool: 'add_expression',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Opacity', expression: 'system.callSystem("whoami")' }
      }, { allowedPaths: [tmp] });
      assert.equal(evilExpr.ok, false);
      assert.equal(evilExpr.code, 'UNSAFE_EXPRESSION');

      const evalExpr = validateCommandRequest({
        tool: 'add_expression',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Opacity', expression: 'eval("1+1")' }
      }, { allowedPaths: [tmp] });
      assert.equal(evalExpr.ok, false);
      assert.equal(evalExpr.code, 'UNSAFE_EXPRESSION');

      const benignExpr = validateCommandRequest({
        tool: 'add_expression',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Opacity', expression: 'wiggle(2, 10)' }
      }, { allowedPaths: [tmp] });
      assert.equal(benignExpr.ok, true);
      assert.equal(benignExpr.requiresApproval, true);

      // 2. ExtendScript defense-in-depth also blocks dangerous expressions even if called directly
      const directEvil = ctx.execute({
        id: 'ex-1',
        tool: 'add_expression',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Opacity', expression: 'new File("/etc/passwd").open("r")' }
      });
      assert.equal(directEvil.status, 'failed');
      assert.equal(directEvil.error.code, 'UNSAFE_EXPRESSION');

      // 3. Reviewed safe expression template works without arbitrary code
      const tplRes = ctx.execute({
        id: 'ex-2',
        tool: 'apply_expression_template',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Position', template: 'wiggle', frequency: 2.5, amplitude: 18 }
      });
      assert.equal(tplRes.status, 'completed');
      assert.equal(tplRes.details[0].after, 'wiggle(2.5, 18);');

      // 4. Checkpoint save_project_copy creates non-overwriting timestamped backups, and save_project blocks silent overwrite
      const cpRes1 = ctx.execute({ id: 'sv-1', tool: 'save_project_copy', arguments: { directory: tmp, label: 'before_audio' } });
      assert.equal(cpRes1.status, 'completed');
      assert.equal(fs.existsSync(cpRes1.data.path), true);

      const cpRes2 = ctx.execute({ id: 'sv-1b', tool: 'save_project_copy', arguments: { directory: tmp, label: 'before_audio' } });
      assert.equal(cpRes2.status, 'completed');
      assert.notEqual(cpRes2.data.path, cpRes1.data.path);

      const existingProj = path.join(tmp, 'AnotherExistingProject.aep');
      fs.writeFileSync(existingProj, 'DO_NOT_OVERWRITE');
      const saveOverwriteBlocked = ctx.execute({ id: 'sv-2', tool: 'save_project', arguments: { path: existingProj } });
      assert.equal(saveOverwriteBlocked.status, 'failed');
      assert.equal(saveOverwriteBlocked.error.code, 'FILE_EXISTS_OVERWRITE_BLOCKED');

      // 5. set_render_output also refuses silent overwrite when file exists
      const rqAdd = ctx.execute({ id: 'rq-1', tool: 'add_to_render_queue', arguments: { compName: 'Main Comp' } });
      assert.equal(rqAdd.status, 'completed');
      const existingOut = path.join(tmp, 'final.mov');
      fs.writeFileSync(existingOut, 'EXISTING_RENDER');
      const rqBlocked = ctx.execute({ id: 'rq-2', tool: 'set_render_output', arguments: { itemIndex: 1, outputPath: existingOut } });
      assert.equal(rqBlocked.status, 'failed');
      assert.equal(rqBlocked.error.code, 'FILE_EXISTS_OVERWRITE_BLOCKED');

      const rqFresh = ctx.execute({ id: 'rq-3', tool: 'set_render_output', arguments: { itemIndex: 1, outputPath: path.join(tmp, 'final_v2.mov') } });
      assert.equal(rqFresh.status, 'completed');

      const rqList = ctx.execute({ id: 'rq-4', tool: 'list_render_queue', arguments: {} });
      assert.equal(rqList.status, 'completed');
      assert.equal(rqList.data.items.length, 1);

      const rqDel = ctx.execute({ id: 'rq-5', tool: 'remove_render_queue_item', arguments: { renderQueueIndex: 1 } });
      assert.equal(rqDel.status, 'completed');
      assert.equal(ctx.execute({ id: 'rq-6', tool: 'list_render_queue', arguments: {} }).data.items.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
