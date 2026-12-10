
      (function () {
        var isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        var ua = navigator.userAgent || '';
        var isAndroid = /Android/i.test(ua) || /Android/i.test((navigator.userAgentData && navigator.userAgentData.platform) || '');
        // Prefer an explicit PixHero app UA token; otherwise recognize standard mobile WebViews.
        var explicitApp = /\bPixHero(?:App)?\b/i.test(ua);
        var iosBrowser = /Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\/|DuckDuckGo|Brave\/|YaBrowser\/|GSA\/|FBAN|FBAV|Instagram|Line\//i.test(ua);
        var iosWebView = isIOS && /AppleWebKit\//i.test(ua) && !iosBrowser;
        var androidWebView = isAndroid && /(?:;\s*wv\b|\bwv\))/i.test(ua) && !/FBAN|FBAV|Instagram|Line\//i.test(ua);
        var appMode = (isIOS || isAndroid) && (explicitApp || iosWebView || androidWebView);
        document.documentElement.classList.toggle('pixhero-app-mode', appMode);
        if (!appMode) {
          var favicon = document.querySelector('link[rel="icon"]');
          if (favicon) favicon.href = 'https://raw.githubusercontent.com/cncreativesph/races/main/Logos/CN%20without%20text.png';
        }
        document.documentElement.dataset.pixheroDevice = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
        if (isIOS || isAndroid) document.documentElement.classList.add('mobile-compact');
      })();
    