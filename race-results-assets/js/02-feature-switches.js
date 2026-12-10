
      window.PIXHERO_OPENING_MEDIA = Object.freeze({
        bt21Overlay: false,
        backgroundMusic: false
      });
      document.documentElement.classList.toggle('pixhero-bt21-overlay-enabled', window.PIXHERO_OPENING_MEDIA.bt21Overlay);
      // Set to true to restore the Humble Runner name/email photo-access form.
      window.PIXHERO_PHOTO_ACCESS = Object.freeze({
        humbleRunnerPopup: false
      });
    