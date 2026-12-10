
(() => {
  const prompt = document.getElementById('finisher-app-prompt');
  const message = prompt.querySelector('.finisher-prompt-message');
  const store = prompt.querySelector('[data-store]');
  prompt.querySelector('[data-close]').addEventListener('click', () => prompt.close());
  window.openFinisherAppPrompt = () => {
    const device = document.documentElement.dataset.pixheroDevice;
    const androidComingSoon = isAndroidPersonalizationRestricted();
    message.textContent = androidComingSoon
      ? 'This feature is currently available on iOS. Coming very soon to Android devices. Stay tuned!'
      : device === 'desktop'
        ? 'Download the PixHero app on your mobile device to use this feature.'
        : 'Download the PixHero mobile app to use this feature.';
    store.hidden = true;
    store.removeAttribute('href');
    store.textContent = '';
    if (androidComingSoon) {
      // Already in the Android app; no download button is needed.
    } else if (device === 'ios') {
      store.href = 'https://apps.apple.com/ph/app/pixhero/id6749287330';
      store.textContent = 'Download on the App Store';
      store.hidden = false;
    } else if (device === 'android') {
      store.href = 'https://play.google.com/store/apps/details?id=pixheroapp.com';
      store.textContent = 'Get it on Google Play';
      store.hidden = false;
    }
    if (!prompt.open) prompt.showModal();
  };
})();
