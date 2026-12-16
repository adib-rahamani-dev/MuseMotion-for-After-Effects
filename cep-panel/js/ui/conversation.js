(function (global) {
  'use strict';

  var CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  var DOT_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>';

  function createConversation(listEl, scrollContainerEl) {
    function scrollToBottom() {
      if (scrollContainerEl) {
        scrollContainerEl.scrollTop = scrollContainerEl.scrollHeight;
      }
    }

    function trimHistory() {
      while (listEl.children.length > 40) {
        listEl.removeChild(listEl.firstChild);
      }
    }

    function addUserMessage(text) {
      var card = document.createElement('div');
      card.className = 'muse-msg muse-msg-user';
      var p = document.createElement('div');
      p.className = 'muse-msg-text';
      p.textContent = text;
      card.appendChild(p);
      listEl.appendChild(card);
      trimHistory();
      scrollToBottom();
      return card;
    }

    function createMuseActivityCard(initialTitle, steps) {
      var card = document.createElement('div');
      card.className = 'muse-msg muse-msg-muse';

      var textEl = document.createElement('div');
      textEl.className = 'muse-msg-text';
      textEl.textContent = initialTitle;
      card.appendChild(textEl);

      var timeline = document.createElement('div');
      timeline.className = 'muse-activity-list';
      var stepEls = (steps || []).map(function (label, idx) {
        var row = document.createElement('div');
        row.className = 'muse-activity-step' + (idx === 0 ? ' is-active' : '');
        row.innerHTML = (idx === 0 ? DOT_SVG : DOT_SVG) + '<span>' + label + '</span>';
        timeline.appendChild(row);
        return row;
      });
      if (stepEls.length > 0) card.appendChild(timeline);

      var detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'muse-details-toggle hidden';
      detailsBtn.textContent = 'جزئیات';

      var detailsPre = document.createElement('pre');
      detailsPre.className = 'muse-details-pre hidden';
      detailsPre.setAttribute('dir', 'ltr');

      detailsBtn.addEventListener('click', function () {
        var open = detailsPre.classList.toggle('hidden');
        detailsBtn.textContent = open ? 'جزئیات' : 'بستن جزئیات';
      });

      card.appendChild(detailsBtn);
      card.appendChild(detailsPre);
      listEl.appendChild(card);
      trimHistory();
      scrollToBottom();

      return {
        setStep: function (activeIdx) {
          stepEls.forEach(function (row, idx) {
            row.classList.remove('is-active', 'is-done');
            if (idx < activeIdx) {
              row.classList.add('is-done');
              row.firstChild.outerHTML = CHECK_SVG;
            } else if (idx === activeIdx) {
              row.classList.add('is-active');
            }
          });
          scrollToBottom();
        },
        complete: function (humanSummary, detailsObj, isError) {
          textEl.textContent = humanSummary;
          if (isError) card.classList.add('muse-msg-error');
          stepEls.forEach(function (row) {
            row.classList.remove('is-active');
            if (!isError) {
              row.classList.add('is-done');
              row.firstChild.outerHTML = CHECK_SVG;
            }
          });
          if (detailsObj && Object.keys(detailsObj).length > 0) {
            detailsBtn.classList.remove('hidden');
            detailsPre.textContent = JSON.stringify(detailsObj, null, 2);
          }
          scrollToBottom();
        }
      };
    }

    function addMuseNote(humanText, detailsObj, isError) {
      var entry = createMuseActivityCard(humanText, []);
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
