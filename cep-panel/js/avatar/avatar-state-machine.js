(function (global) {
  'use strict';

  var STATE_PRIORITY = {
    grumpy: 100,
    approval: 90,
    sad: 80,
    working: 70,
    loading: 65,
    thinking: 60,
    confused: 55,
    surprised: 50,
    excited: 50,
    talking: 40,
    success: 40,
    happy: 40,
    love: 40,
    greeting: 40,
    listening: 20,
    sleepy: 15,
    idle: 10
  };

  var VALID_STATES = Object.keys(STATE_PRIORITY);

  var STATE_ALIASES = {
    waiting_approval: 'approval',
    error: 'sad',
    offline: 'sleepy'
  };

  function normalizeStateName(name) {
    var key = String(name || '');
    return STATE_ALIASES[key] || key;
  }

  function createAvatarStateMachine(options) {
    options = options || {};
    var idleTimeoutMs = Number(options.idleTimeoutMs !== undefined ? options.idleTimeoutMs : 90000);
    var current = {
      type: 'avatar.state',
      state: 'idle',
      message: '',
      technicalMessage: '',
      progress: null,
      durationMs: 0,
      priority: STATE_PRIORITY.idle,
      updatedAt: Date.now()
    };

    var baselineState = 'idle';
    var baselineMessage = '';
    var lockedByEmergencyStop = false;
    var lockedByApproval = false;
    var revertTimer = null;
    var idleTimer = null;
    var listeners = [];

    function notify() {
      var snap = getState();
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](snap); } catch (_err) {}
      }
    }

    function clearRevertTimer() {
      if (revertTimer) {
        clearTimeout(revertTimer);
        revertTimer = null;
      }
    }

    function resetIdleSleepTimer() {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (idleTimeoutMs <= 0 || lockedByEmergencyStop || lockedByApproval) return;
      if (current.state === 'idle' || current.state === 'listening') {
        idleTimer = setTimeout(function () {
          if (!lockedByEmergencyStop && !lockedByApproval && (current.state === 'idle' || current.state === 'listening')) {
            applyTransition({
              state: 'sleepy',
              message: 'بیکاری طولانی شد، یه چرت می‌زنم…',
              technicalMessage: 'آواتار در حالت آماده به کار (بیکاری طولانی)',
              priority: STATE_PRIORITY.sleepy,
              durationMs: 0
            });
          }
        }, idleTimeoutMs);
        if (idleTimer.unref) idleTimer.unref();
      }
    }

    function applyTransition(evt) {
      clearRevertTimer();
      var st = evt.state;
      var prio = typeof evt.priority === 'number' ? evt.priority : (STATE_PRIORITY[st] || 10);
      var dur = Number(evt.durationMs || 0);

      current = {
        type: 'avatar.state',
        state: st,
        message: evt.message || '',
        technicalMessage: evt.technicalMessage || evt.message || '',
        progress: (typeof evt.progress === 'number' && isFinite(evt.progress))
          ? Math.max(0, Math.min(100, evt.progress))
          : null,
        durationMs: dur,
        priority: prio,
        updatedAt: Date.now()
      };

      if (dur > 0) {
        revertTimer = setTimeout(function () {
          if (lockedByEmergencyStop) {
            applyTransition({
              state: 'grumpy',
              message: 'متوقف شد',
              technicalMessage: 'Emergency Stop فعال است.',
              priority: STATE_PRIORITY.grumpy,
              durationMs: 0
            });
            return;
          }
          if (lockedByApproval) {
            applyTransition({
              state: 'approval',
              message: 'برای این کار تأییدت رو لازم دارم.',
              technicalMessage: 'در انتظار تأیید عملیات حساس',
              priority: STATE_PRIORITY.approval,
              durationMs: 0
            });
            return;
          }
          applyTransition({
            state: baselineState,
            message: baselineMessage,
            technicalMessage: baselineMessage,
            priority: STATE_PRIORITY[baselineState] || 10,
            durationMs: 0
          });
        }, dur);
        if (revertTimer.unref) revertTimer.unref();
      }

      resetIdleSleepTimer();
      notify();
      return getState();
    }

    function dispatch(event) {
      try {
        if (!event || typeof event !== 'object') return { accepted: false, reason: 'invalid_event' };
        var st = normalizeStateName(event.state || '');
        if (VALID_STATES.indexOf(st) === -1) {
          return { accepted: false, reason: 'unknown_state' };
        }
        event = Object.assign({}, event, { state: st });

        var incomingPrio = typeof event.priority === 'number' ? event.priority : (STATE_PRIORITY[st] || 10);

        if (lockedByEmergencyStop && !event.force && incomingPrio < STATE_PRIORITY.grumpy) {
          return { accepted: false, reason: 'blocked_by_emergency_stop', state: getState() };
        }

        if (lockedByApproval && !event.force && incomingPrio < STATE_PRIORITY.approval) {
          return { accepted: false, reason: 'blocked_by_approval', state: getState() };
        }

        // Priority rule: don't let lower-priority transient event interrupt higher-priority active state unless force=true
        if (!event.force && current.durationMs > 0 && incomingPrio < current.priority) {
          return { accepted: false, reason: 'lower_priority', state: getState() };
        }

        return { accepted: true, state: applyTransition(event) };
      } catch (err) {
        return { accepted: false, reason: err.message };
      }
    }

    function setBaseline(stateName, message) {
      if (VALID_STATES.indexOf(stateName) !== -1) {
        baselineState = stateName;
        baselineMessage = message || '';
      }
    }

    function setEmergencyStop(active) {
      lockedByEmergencyStop = Boolean(active);
      if (lockedByEmergencyStop) {
        dispatch({
          state: 'grumpy',
          message: 'متوقف شد',
          technicalMessage: 'Emergency Stop فعال شد.',
          priority: 100,
          durationMs: 0,
          force: true
        });
      } else {
        dispatch({
          state: baselineState,
          message: baselineMessage || 'آماده به کار',
          technicalMessage: baselineMessage || 'Emergency Stop رفع شد.',
          priority: STATE_PRIORITY[baselineState],
          durationMs: 0,
          force: true
        });
      }
    }

    function setApprovalPending(active, message) {
      lockedByApproval = Boolean(active);
      if (lockedByApproval) {
        dispatch({
          state: 'approval',
          message: message || 'برای این کار تأییدت رو لازم دارم.',
          technicalMessage: 'عملیات حساس در انتظار تأیید کاربر است.',
          priority: 90,
          durationMs: 0,
          force: true
        });
      } else if (!lockedByEmergencyStop) {
        dispatch({
          state: baselineState,
          message: baselineMessage,
          technicalMessage: baselineMessage,
          priority: STATE_PRIORITY[baselineState],
          durationMs: 0,
          force: true
        });
      }
    }

    function getState() {
      return Object.assign({}, current);
    }

    function subscribe(fn) {
      if (typeof fn === 'function') listeners.push(fn);
      return function unsubscribe() {
        listeners = listeners.filter(function (item) { return item !== fn; });
      };
    }

    function destroy() {
      clearRevertTimer();
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      listeners = [];
    }

    return {
      STATE_PRIORITY: STATE_PRIORITY,
      VALID_STATES: VALID_STATES,
      dispatch: dispatch,
      setBaseline: setBaseline,
      setEmergencyStop: setEmergencyStop,
      setApprovalPending: setApprovalPending,
      getState: getState,
      subscribe: subscribe,
      destroy: destroy
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      createAvatarStateMachine: createAvatarStateMachine,
      STATE_PRIORITY: STATE_PRIORITY,
      VALID_STATES: VALID_STATES
    };
  } else {
    global.MuseMotionAvatarStateMachine = {
      create: createAvatarStateMachine,
      STATE_PRIORITY: STATE_PRIORITY,
      VALID_STATES: VALID_STATES
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
