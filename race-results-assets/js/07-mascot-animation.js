
(function () {
  var popup = document.getElementById('pixheroKittyPopup');
  if (!document.documentElement.classList.contains('pixhero-app-mode')) {
    if (popup) popup.remove();
    return;
  }
  var showOverlay = window.PIXHERO_OPENING_MEDIA.bt21Overlay && !!popup;
  // Keep only the character artwork, not the full-screen hint or arrows.
  var cardTemplate = document.getElementById('pixheroHelloKittyCardTemplate');
  var mascotTemplate = cardTemplate && cardTemplate.content.querySelector('picture');
  if (mascotTemplate) mascotTemplate = mascotTemplate.cloneNode(true);
  var raceList = document.getElementById('raceList');
  function attachCardMascot() {
    if (!raceList || !mascotTemplate) return;
    var cards = raceList.querySelectorAll('.race-card');
    for (var i = 0; i < cards.length; i++) {
      var title = cards[i].querySelector('.race-name');
      if (!title || !/^HELLO\s+KITTY\s+RUN\b/i.test(title.textContent.trim())) continue;
      var card = cards[i];
      var panel = card.querySelector('.photo-results-section');
      var photographers = panel && panel.querySelector('.photo-photographers');
      if (!panel || !photographers || !photographers.children.length || card.querySelector('.kitty-card-mascot')) continue;
      var mascot = mascotTemplate.cloneNode(true);
      mascot.className = 'kitty-card-mascot';
      mascot.setAttribute('aria-hidden', 'true');
      panel.classList.add('kitty-card-anchor');
      panel.appendChild(mascot);
    }
  }
  function finishOpening() {
    if (popup && popup.parentNode) popup.parentNode.removeChild(popup);
    attachCardMascot();
    // Results are rebuilt when loading, filtering, paging or refreshing.
    if (raceList && typeof MutationObserver !== 'undefined') {
      var observer = new MutationObserver(attachCardMascot);
      observer.observe(raceList, { childList: true });
    }
  }
  if (showOverlay) window.setTimeout(finishOpening, 5500);
  else finishOpening();
})();
