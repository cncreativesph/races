
(() => {
if (!document.documentElement.classList.contains('pixhero-app-mode')) return;
// Original decorative assets are loaded only when their feature is enabled.
const assets=[["srcset","race-results-assets/media/hello-kitty-still.png"],["src","race-results-assets/media/hello-kitty-running.gif"],["srcset","race-results-assets/media/bt21-still.png"],["src","race-results-assets/media/bt21-running.gif"],["src","race-results-assets/media/arrow-left.png"],["src","race-results-assets/media/arrow-right.png"]];
const nodes=[...document.querySelectorAll('[data-pixasset]')];
for(const template of document.querySelectorAll('template'))nodes.push(...template.content.querySelectorAll('[data-pixasset]'));
for(const el of nodes){
 if (!window.PIXHERO_OPENING_MEDIA.bt21Overlay && el.closest('#pixheroKittyPopup')) continue;
 const asset=assets[Number(el.dataset.pixasset)];
 if(!asset)continue;
 const [attr,url]=asset;
 el.setAttribute(attr,url);el.removeAttribute('data-pixasset');
}
})();
