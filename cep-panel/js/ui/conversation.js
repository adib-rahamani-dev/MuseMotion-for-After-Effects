(function (global) {
  'use strict';

  function createConversation(listEl, scrollContainerEl) {
    function scrollToBottom() {
      if (scrollContainerEl) {
        scrollContainerEl.scrollTop = scrollContainerEl.scrollHeight;
      }
    }

    function trimHistory() {
      while (listEl.children.length > 36) {
        listEl.removeChild(listEl.firstChild);
      }
    }

    function addUserMessage(text) {
      var bubble = document.createElement('div');
      bubble.className = 'muse-user-msg';
      bubble.textContent = String(text || '');
      listEl.appendChild(bubble);
      trimHistory();
      scrollToBottom();
      return bubble;
    }

    function createMuseActivityCard(initialTitle) {
      var turn = document.createElement('div');
      turn.className = 'muse-muse-turn';

      // Build activity row purely with DOM APIs (zero innerHTML for XSS/CSP defense)
      var activityRow = document.createElement('div');
      activityRow.className = 'muse-activity-line';
      var dot = document.createElement('span');
      dot.className = 'muse-activity-dot';
      dot.setAttribute('aria-hidden', 'true');
      var labelSpan = document.createElement('span');
      labelSpan.textContent = String(initialTitle || '');
      activityRow.appendChild(dot);
      activityRow.appendChild(labelSpan);

      var textEl = document.createElement('div');
      textEl.className = 'muse-muse-text hidden';

      var detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'muse-details-toggle hidden';
      detailsBtn.textContent = 'جزئیات';

      var detailsPre = document.createElement('pre');
      detailsPre.className = 'muse-details-pre hidden';
      detailsPre.setAttribute('dir', 'ltr');

      detailsBtn.addEventListener('click', function () {
        var isHidden = detailsPre.classList.toggle('hidden');
        detailsBtn.textContent = isHidden ? 'جزئیات' : 'بستن جزئیات';
      });

      turn.appendChild(activityRow);
      turn.appendChild(textEl);
      turn.appendChild(detailsBtn);
      turn.appendChild(detailsPre);
      listEl.appendChild(turn);
      trimHistory();
      scrollToBottom();

      return {
        setStepText: function (label) {
          labelSpan.textContent = String(label || '');
          scrollToBottom();
        },
        complete: function (humanSummary, detailsObj, isError) {
          activityRow.classList.add('hidden');
          textEl.textContent = String(humanSummary || '');
          textEl.classList.remove('hidden');
          if (isError) turn.classList.add('is-error');
          if (detailsObj && Object.keys(detailsObj).length > 0) {
            detailsBtn.classList.remove('hidden');
            detailsPre.textContent = JSON.stringify(detailsObj, null, 2);
          }
          scrollToBottom();
        }
      };
    }

    function addMuseNote(humanText, detailsObj, isError) {
      var entry = createMuseActivityCard(humanText);
      entry.complete(humanText, detailsObj, isError);
      return entry;
    }

    return {
      addUserMessage: addUserMessage,
      createMuseActivityCard: createMuseActivityCard,
      addMuseNote: addMuseNote
    };
  }

  global.MuseUIConversation = { create: createConversation };
})(window);
