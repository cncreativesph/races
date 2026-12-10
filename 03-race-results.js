
        const FILTER_VISIBILITY_KEY = 'pixhero.results.filtersVisible';
        function readFilterVisibility() {
            try { return localStorage.getItem(FILTER_VISIBILITY_KEY) !== 'false'; }
            catch (_) { return true; }
        }
        function saveFilterVisibility(visible) {
            try { localStorage.setItem(FILTER_VISIBILITY_KEY, String(visible)); }
            catch (_) { /* Keep the current in-memory preference if storage is unavailable. */ }
        }
  // State management
  const state = {
  view: 'photos', // 'photos' or 'calendar'
  races: [],
  photos: [],
  filters: {
  distance: [],
  organizer: [],
  month: [],
  year: [],
  day: []
  },
  searchTerm: '',
  filtersVisible: readFilterVisibility(),
  expandedFilters: {
  distance: false,
  organizer: true,
  month: true,
  year: true,
  day: true // Day filter initially expanded
  },
  suggestions: [],
  hiddenFilters: new Set(), // Track which filters should remain hidden
  pagination: { page: 1, perPage: 25 }
  };

  // DOM elements
  const headerTitle = document.querySelector('.header h1');
		headerTitle.textContent = 'Race Results & Photos';
  //const toggleViewButton = document.getElementById('toggleViewButton');
  const refreshButton = document.getElementById('refreshButton');
  const searchInput = document.getElementById('searchInput');
		
		const clearSearchBtn = document.getElementById('clearSearchBtn');
		
let navLottieInstance = null;

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function showNavLoader(){
  const navLoader = document.getElementById('navLoader');
  const navLottie = document.getElementById('navLottie');
  const navSpinner = document.getElementById('navSpinner');
  if (!navLoader) return;

  navLoader.style.display = 'flex';
  if (!document.documentElement.classList.contains('pixhero-app-mode')) {
    if (navLottie) navLottie.style.display = 'none';
    if (navSpinner) navSpinner.style.display = 'none';
    const label = document.getElementById('navStaticLabel');
    if (label) label.hidden = false;
    return;
  }

  if (!window.lottie || !navLottie) {
    if (navSpinner) navSpinner.style.display = 'block';
    return;
  }

  if (navSpinner) navSpinner.style.display = 'none';

  const renderer = isIOS() ? 'canvas' : 'svg';

  if (!navLottieInstance) {
    navLottieInstance = lottie.loadAnimation({
      container: navLottie,
      renderer,
      loop: true,
      autoplay: true,
      path: 'https://raw.githubusercontent.com/cncreativesph/races/main/Lottie.json',
      rendererSettings: renderer === 'svg'
  ? { preserveAspectRatio: 'xMidYMid slice' }
  : { clearCanvas: true }
    });
  } else {
    navLottieInstance.play();
  }
}

		
  // The initial list uses skeletons only. The fullscreen loader is for
  // outbound photo navigation, not for startup.



		function toggleClearBtn(){
		  clearSearchBtn.classList.toggle('hidden', !searchInput.value.trim());
		}

		searchInput.addEventListener('input', () => {
		  state.searchTerm = searchInput.value.trim();
		  toggleClearBtn();
		});

		clearSearchBtn.addEventListener('click', () => {
		  searchInput.value = '';
		  state.searchTerm = '';
		  searchSuggestions.classList.add('hidden');
		  toggleClearBtn();

		  if (state.view === 'photos') loadPhotoData();
		  else renderCurrentView();

		  searchInput.focus();
		});

  const searchSuggestions = document.getElementById('searchSuggestions');
  const toggleFiltersButton = document.getElementById('toggleFiltersButton');
  const filtersContainer = document.getElementById('filtersContainer');
  const APP_FEATURES_ENABLED = document.documentElement.classList.contains('pixhero-app-mode');
  // Set to true when Android personalization is ready for release.
  const ALLOW_ANDROID_PERSONALIZATION = true;
  function isAndroidPersonalizationRestricted() {
    const root = document.documentElement;
    return !ALLOW_ANDROID_PERSONALIZATION &&
      root.classList.contains('pixhero-app-mode') && root.dataset.pixheroDevice === 'android';
  }
  // TEMPORARY: allow the normal editor for in-progress personalization. Set false to restore notifications.
  const ALLOW_PENDING_PERSONALIZATION = false;
  // TEMPORARY: allow desktop-browser testing of the McDonald's Stripes Run only,
  // even while personalizationStatus is in-progress. Set false to disable.
  const ALLOW_MCDONALDS_DESKTOP_PENDING_TEST = false;
  const distanceFilters = document.getElementById('distanceFilters');
  const organizerFilters = document.getElementById('organizerFilters');
  const monthFilters = document.getElementById('monthFilters');
  const yearFilters = document.getElementById('yearFilters');
  const dayFilters = document.getElementById('dayFilters');
  const yearFilterContainer = document.getElementById('yearFilterContainer');
  const dayFilterContainer = document.getElementById('dayFilterContainer');
  const distanceFilterContainer = document.getElementById('distanceFilterContainer');
  const raceList = document.getElementById('raceList');

  
  const paginationContainer = document.getElementById('paginationContainer');

		// Move Refresh button into sticky footer (left of pagination)
		const stickyFooterBarInner = document.getElementById('stickyFooterBarInner');

		if (refreshButton && stickyFooterBarInner && paginationContainer) {
		  stickyFooterBarInner.insertBefore(refreshButton, paginationContainer);

		  // make sure it is visible + styled
		  refreshButton.classList.remove('toggle-button', 'refresh', 'hidden');
		  refreshButton.classList.add('sticky-refresh-btn');
		}

  // Retry read-only data requests, with a bounded timeout and shared in-flight requests.
  const pixheroPendingData = new Map();
  function fetchData(url) {
    if (pixheroPendingData.has(url)) return pixheroPendingData.get(url);
    const pending = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const response = await fetch(url, {signal: controller.signal, cache: 'no-cache'});
          if (!response.ok) throw new Error('Data unavailable');
          const data = await response.json();
          if (!Array.isArray(data)) throw new Error('Invalid data');
          return data;
        } catch (error) {
          console.warn('PixHero data request failed, attempt', attempt + 1);
        } finally { clearTimeout(timer); }
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
      }
      throw new Error('Unable to load data');
    })().finally(() => pixheroPendingData.delete(url));
    pixheroPendingData.set(url, pending);
    return pending;
  }
  let pixheroLoadVersion = 0;

  // Load data based on current view
  async function loadData() {
  const version = ++pixheroLoadVersion;
  try {
  raceList.innerHTML = `
					
  <div class="skeleton h-24 w-full mb-3"></div>
  <div class="skeleton h-24 w-full mb-3"></div>
  <div class="skeleton h-24 w-full mb-3"></div>
					
  `;
  
  // Reset filters
  state.filters = {
  distance: [],
  organizer: [],
  month: [],
  year: [],
  day: []
  };
  
  // Reveal filters only after their options are prepared.
  filtersContainer.style.display = 'none';
  
  if (state.view === 'photos') {
  try {
  const data = await fetchData('https://raw.githubusercontent.com/cncreativesph/races/main/photogs.json');
  if (version !== pixheroLoadVersion) return;
  state.photos = data;
						if (APP_FEATURES_ENABLED) setupFilters(data, true);
  filtersContainer.style.display = APP_FEATURES_ENABLED ? 'block' : 'none';
  renderPhotos();
  } catch (error) {
  if (version === pixheroLoadVersion) showError();
  }
  } else {
  try {
  const data = await fetchData('https://raw.githubusercontent.com/cncreativesph/races/main/racesphil.json');
  if (version !== pixheroLoadVersion) return;
  state.races = data;
  renderRaces();
  if (APP_FEATURES_ENABLED) setupFilters(data, false);
  filtersContainer.style.display = APP_FEATURES_ENABLED ? 'block' : 'none';
  } catch (error) {
  if (version === pixheroLoadVersion) showError();
  }
  }
  } catch (error) {
  console.error('Error loading data:', error);
  if (version === pixheroLoadVersion) showError();
  }
  }


		function sortRacesByDateAndName(races) {
			return races.sort((a, b) => {
				const dateA = new Date(a.date);
				const dateB = new Date(b.date);

				// 1️⃣ Sort by event date
				if (!isNaN(dateA) && !isNaN(dateB)) {
					if (dateA.getTime() !== dateB.getTime()) {
						return dateA - dateB;
					}
				}

				// 2️⃣ If same date, sort alphabetically by race name
				const nameA = (a.name || '').toLowerCase();
				const nameB = (b.name || '').toLowerCase();

				return nameA.localeCompare(nameB);
			});
		}

  // Load photo data specifically - used for search and refresh in photos view
  async function loadPhotoData() {
  const version = ++pixheroLoadVersion;
  try {
  raceList.innerHTML = `
  <div class="skeleton h-24 w-full mb-3"></div>
  <div class="skeleton h-24 w-full mb-3"></div>
  <div class="skeleton h-24 w-full mb-3"></div>
					
  `;
  
  const data = await fetchData('https://raw.githubusercontent.com/cncreativesph/races/main/photogs.json');
  if (version !== pixheroLoadVersion) return;
  state.photos = data;
  if (APP_FEATURES_ENABLED) setupFilters(data, true);
  renderPhotos();
  } catch (error) {
  if (version === pixheroLoadVersion) showError();
  }
  }

  function showError() {
  raceList.innerHTML = `
				
  <div class="p-4 text-center">
  <svg xmlns="http://www.w3.org/2000/svg" class="h-12 w-12 mx-auto text-red-500 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
  <p class="text-gray-700">Unable to load data. Please try again.</p>
  <button id="retryButton" class="mt-3 bg-blue-500 text-white px-4 py-2 rounded-lg">TRY AGAIN</button>
  </div>
  `;
  
  document.getElementById('retryButton').addEventListener('click', () => {
  loadData();
  });
  }

  window.addEventListener('online', () => {
    if (document.getElementById('retryButton')) loadData();
  });

  // Normalize organizer names
  function normalizeOrganizerName(name) {
  if (!name) return '';
  name = name.toUpperCase().trim();
  if (name.includes('SMOKE10')) return 'SMOKE10';
  if (name.includes('RUNRIO')) return 'RUNRIO';
  if (name.includes('GREEN MEDIA')) return 'GREEN MEDIA';
			if (name.includes('HYVESPORTS')) return 'HYVESPORTS';
			if (name.includes('PINOY FITNESS')) return 'PINOY FITNESS';
  return name;
  }
		
		function normalizePhotographerName(input) {
		  if (!input) return '';
		  const raw = String(input).trim();
		  const s = raw.toLowerCase().replace(/\s+/g, ' ');

		  // Handle common variants
		  const compact = s.replace(/\s/g, '');
		  if (compact === 'racedayphotos') return 'Race Day Photos';
		  if (compact === 'racekitclaimingphotos') return 'Race Kit Claiming Photos';
		  
		  // CN Creatives combinations - highest priority first
		  if (
			s.includes('cn creatives x smooth x stories') ||
			s.includes('cn creatives × smooth × stories') ||
			(s.includes('cn creatives') && s.includes('smooth') && s.includes('stories'))
		  ) return 'CN Creatives x Smooth x Stories';

		  if (
			s.includes('cn creatives x smooth') ||
			s.includes('cn creatives × smooth') ||
			(s.includes('cn creatives') && s.includes('smooth') && !s.includes('stories'))
		  ) return 'CN Creatives x Smooth';

		  if (
			s.includes('cn creatives x stories') ||
			s.includes('cn creatives × stories') ||
			(s.includes('cn creatives') && s.includes('stories') && !s.includes('smooth'))
		  ) return 'CN Creatives x Stories';



		  if (s.includes('cn creatives') || compact.includes('cncreatives')) return 'CN Creatives';
		  if (s.includes('ar sports') || compact.includes('arsportsph')) return 'AR Sports PH';
		  if (s.includes('genuine sole') || compact.includes('genuinesole')) return 'Genuine Sole';
		  if (s.includes('humble runner') || compact.includes('humblerunner')) return 'Humble Runner';
		  if (s.includes('ph running overload') || (s.includes('ph running') && s.includes('overload'))) return 'PH Running Overload';
		  if (s.includes('pinoy fitness') || compact.includes('pinoyfitness')) return 'Pinoy Fitness';
		  if (s.includes('22 pixels') || compact.includes('22pixels')) return '22Pixels';
		  if (s.includes('running photographers') || compact.includes('runningphotographers')) return 'Running Photographers';
		  if (s.includes('run zion') || compact.includes('runzion')) return 'Run Zion';
		  if (s.includes('bicolano runner') || compact.includes('bicolanorunner')) return 'Bicolano Runner';

		  // Unknown photographer → just cleaned
		  return raw.replace(/\s+/g, ' ');
		}

		function normalizeLocation(loc) {
		  if (!loc) return '';
		  const s = loc.trim().toLowerCase();

		  // MOA
		  if (s === 'moa' || s.includes('mall of asia')) return 'Mall of Asia, Pasay City';
		  if (s.includes('mall of asia, pasay')) return 'Mall of Asia, Pasay City';

		  // Filinvest
		  if (s.includes('filinvest')) return 'Filinvest, Alabang, Muntinlupa City';

		  // Ayala
		  if (s.includes('ayala') && s.includes('makati')) return 'Ayala, Makati City';

		  // UP Diliman
		  if (s.includes('up diliman')) return 'UP Diliman, Quezon City';
		  if (s.includes('up diliman, quezon')) return 'UP Diliman, Quezon City';

		  // Vermosa
		  if (s.includes('vermosa')) return 'Vermosa, Imus, Cavite';

		  // Quirino
		  if (
			  (s.includes('quirino') && s.includes('grandstand')) ||
			  s.includes('quirino grandstand') ||
			  s.includes('quirino grandstand, manila')
			) {
			  return 'Quirino Grandstand, City of Manila';
			}

		  // Fort Santiago
		  if (s.includes('fort santiago')) return 'Fort Santiago, Intramuros, City of Manila';
		  
		  // Clark
		  if (s.includes('clark')) return 'Clark, Pampanga';

		  // default: title case-ish (optional)
		  return loc.trim();
		}

		function normalizeDistance(raw) {
		  if (!raw) return '';
			  let s = String(raw).trim().replace(/\s+/g, ' ');

			  // ✅ METERS FIRST: 711m, 711 m, 500m, 500 m -> 711M / 500M
			  // (avoid catching km)
			  const meterMatch = s.match(/^(\d+(?:\.\d+)?)\s*m\b/i);
			  if (meterMatch && !/\bkm\b/i.test(s)) {
				// keep as meters, never convert to KM
				const num = meterMatch[1];
				return `${num}M`;
			  }

			  // ✅ KM forms (supports decimals): 21k, 21 km, 21, 2.5km, 1.5 k, etc.
			  // plus optional label after: "1k dog" -> "1KM Dog"
			  // ✅ KM forms (supports decimals) — REQUIRE unit (k/km)
			const kmMatch = s.match(/^(\d+(?:\.\d+)?)\s*(k|km)\b\s*(.*)$/i);
			if (kmMatch) {
			  const num = kmMatch[1];                 // supports 2.5, 1.5, etc.
			  const rest = (kmMatch[3] || '').trim();

			  let result = `${num}KM`;

			  if (rest) {
				const label = rest
				  .split(' ')
				  .filter(Boolean)
				  .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
				  .join(' ');
				result += ` ${label}`;
			  }
			  return result;
			}

			// ✅ If it's ONLY a number (like "21"), treat as KM
			const numOnly = s.match(/^(\d+(?:\.\d+)?)$/);
			if (numOnly) {
			  return `${numOnly[1]}KM`;
			}


			  // fallback
			  return s.toUpperCase();
			}

		const PH_TZ = 'Asia/Manila';

		function getTodayPHStart() {
		  // start of "today" in PH time
		  const parts = new Intl.DateTimeFormat('en-CA', {
			timeZone: PH_TZ,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		  }).formatToParts(new Date());

		  const y = parts.find(p => p.type === 'year').value;
		  const m = parts.find(p => p.type === 'month').value;
		  const d = parts.find(p => p.type === 'day').value;

		  return new Date(`${y}-${m}-${d}T00:00:00+08:00`);
		}

		function parseDatePHStart(dateStr) {
		  if (!dateStr) return null;

		  // If it's YYYY-MM-DD, force PH midnight
		  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
			return new Date(`${dateStr.trim()}T00:00:00+08:00`);
		  }

		  // Otherwise parse, then convert to PH calendar date (midnight PH)
		  const d = new Date(dateStr);
		  if (isNaN(d.getTime())) return null;

		  const parts = new Intl.DateTimeFormat('en-CA', {
			timeZone: PH_TZ,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		  }).formatToParts(d);

		  const y = parts.find(p => p.type === 'year').value;
		  const m = parts.find(p => p.type === 'month').value;
		  const day = parts.find(p => p.type === 'day').value;

		  return new Date(`${y}-${m}-${day}T00:00:00+08:00`);
		}

		// ✅ PH Time helpers (Asia/Manila)
		function getTodayPHMidnight() {
		  const parts = new Intl.DateTimeFormat('en-CA', {
			timeZone: 'Asia/Manila',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		  }).formatToParts(new Date());

		  const y = Number(parts.find(p => p.type === 'year').value);
		  const m = Number(parts.find(p => p.type === 'month').value);
		  const d = Number(parts.find(p => p.type === 'day').value);

		  // local Date object, but representing PH calendar date at midnight
		  return new Date(y, m - 1, d, 0, 0, 0, 0);
		}

		function parseYMDToLocalMidnight(dateStr) {
		  if (!dateStr) return null;

		  // Supports: "YYYY-MM-DD" (and also "YYYY-MM-DDTHH:mm..." by slicing)
		  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
		  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);

		  // fallback
		  const d = new Date(dateStr);
		  if (isNaN(d.getTime())) return null;
		  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
		}

		
  // Setup filters based on data
  function setupFilters(data, isPhotos) {
  // Extract unique values for filters
  const distances = new Set();
  const organizers = new Set();
  const months = new Set();
  const years = new Set();
  const days = new Set();
			
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  // For calendar view, only show future months
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();
  
  data.forEach(item => {
  // Process distances
  const distanceField = isPhotos ? item.distanceP : item.distance;
  if (distanceField) {
  distanceField.split(',').forEach(d => {
					  distances.add(normalizeDistance(d.trim())); // ✅ normalized labels in filter list
					});
  }
  
  // Process organizers (only for races)
  if (!isPhotos && item.organizer) {
  const normalizedOrg = normalizeOrganizerName(item.organizer);
  if (['RUNRIO', 'HYVESPORTS', 'PINOY FITNESS', 'SMOKE10', 'GREEN MEDIA'].includes(normalizedOrg)) {
  organizers.add(normalizedOrg);
  } else {
  organizers.add('Others');
  }
  }
  
  // Process dates
  const dateStr = isPhotos ? item.dateP : item.date;
  if (dateStr) {
  const date = new Date(dateStr);
  if (!isNaN(date.getTime())) {
  // For calendar view, only include future dates
  // For photos view, only include current and past dates
  const shouldInclude = isPhotos ? date <= today : date >= today;
  
  if (shouldInclude) {
  // Month
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(date);
  
  // For calendar view, only show future months or months with future year races
  if (isPhotos || 
  date.getFullYear() > currentYear || 
  (date.getFullYear() === currentYear && date.getMonth() >= currentMonth)) {
  months.add(monthName);
  }
  
  // Year
  const year = date.getFullYear().toString();
  years.add(year);
  
  // Day
  if (!isPhotos) {
  const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(date);
  days.add(dayName);
							}
  }
  }
  }
  });
  
			function clearSearchOnFilterChange() {
			  state.searchTerm = '';
			  searchInput.value = '';
			  searchSuggestions.classList.add('hidden');
			}
			
			
  // Hide Distance filter for Photos view
  distanceFilterContainer.classList.toggle('hidden', isPhotos);
  state.hiddenFilters.delete('distance');
  if (isPhotos) {
  state.hiddenFilters.add('distance');
  }
  
  // Day filter: NEVER show in Photos view
			const showDayFilter = (!isPhotos && days.size > 0);
			dayFilterContainer.classList.toggle('hidden', !showDayFilter);
			state.hiddenFilters.delete('day');
			if (!showDayFilter) state.hiddenFilters.add('day');
  
  // Render distance filters (only for calendar view)
  if (!isPhotos) {
  distanceFilters.innerHTML = '';
  
  // Sort distances by numeric value (descending)
  const sortedDistances = Array.from(distances).sort((a, b) => {
  const numA = parseInt(a.match(/\d+/) || [0]);
  const numB = parseInt(b.match(/\d+/) || [0]);
  return numB - numA; // Descending order
  });
  
  // Add "All" option first
  const allChip = document.createElement('div');
  allChip.className = `filter-chip ${state.filters.distance.length === 0 ? 'active' : ''}`;
  allChip.textContent = 'All';
  allChip.addEventListener('click', () => {
					clearSearchOnFilterChange();
					state.pagination.page = 1; 
  state.filters.distance = [];
  updateFilters();
  renderCurrentView();
  });
  distanceFilters.appendChild(allChip);
  
  // Add individual distance options
  sortedDistances.forEach(distance => {
  const chip = document.createElement('div');
  chip.className = `filter-chip ${state.filters.distance.includes(distance) ? 'active' : ''}`;
  chip.textContent = distance;
  chip.addEventListener('click', () => {
						clearSearchOnFilterChange();
						state.pagination.page = 1; 
  if (state.filters.distance.includes(distance)) {
  state.filters.distance = state.filters.distance.filter(d => d !== distance);
  } else {
							
  state.filters.distance.push(distance);
  }
  updateFilters();
  renderCurrentView();
  });
  distanceFilters.appendChild(chip);
  });
  }
  
  // Render organizer filters (only for races)
  organizerFilters.innerHTML = '';
  organizerFilters.parentElement.classList.toggle('hidden', isPhotos);
  state.hiddenFilters.delete('organizer');
  if (isPhotos) {
  state.hiddenFilters.add('organizer');
  }
  
  if (!isPhotos) {
  // Add "All" option first
  const allChip = document.createElement('div');
  allChip.className = `filter-chip ${state.filters.organizer.length === 0 ? 'active' : ''}`;
  allChip.textContent = 'All';
  allChip.addEventListener('click', () => {
					clearSearchOnFilterChange();
					
  state.filters.organizer = [];
					state.pagination.page = 1; 
  updateFilters();
  renderCurrentView();
  });
  organizerFilters.appendChild(allChip);
  
  // Add specific organizers
  ['RUNRIO', 'HYVESPORTS', 'PINOY FITNESS', 'SMOKE10', 'GREEN MEDIA', 'Others'].forEach(organizer => {
  const chip = document.createElement('div');
  chip.className = `filter-chip ${state.filters.organizer.includes(organizer) ? 'active' : ''}`;
  chip.textContent = organizer.toUpperCase();
  chip.addEventListener('click', () => {
						clearSearchOnFilterChange();
						state.pagination.page = 1; 
  if (state.filters.organizer.includes(organizer)) {
  state.filters.organizer = state.filters.organizer.filter(o => o !== organizer);
  } else {
  state.filters.organizer.push(organizer);
  }
  updateFilters();
  renderCurrentView();
  });
  organizerFilters.appendChild(chip);
  });
  }
  
  // Render month filters
  monthFilters.innerHTML = '';
  const monthOrder = {
  'January': 1, 'February': 2, 'March': 3, 'April': 4, 'May': 5, 'June': 6,
  'July': 7, 'August': 8, 'September': 9, 'October': 10, 'November': 11, 'December': 12
  };
  
  // Add "All" option first
  const allMonthChip = document.createElement('div');
  allMonthChip.className = `filter-chip ${state.filters.month.length === 0 ? 'active' : ''}`;
  allMonthChip.textContent = 'All';
  allMonthChip.addEventListener('click', () => {
				clearSearchOnFilterChange();
				state.pagination.page = 1; 
  state.filters.month = [];
  updateFilters();
  renderCurrentView();
  });
  monthFilters.appendChild(allMonthChip);
  
  // Add individual month options
  Array.from(months).sort((a, b) => monthOrder[a] - monthOrder[b]).forEach(month => {
  const chip = document.createElement('div');
  chip.className = `filter-chip ${state.filters.month.includes(month) ? 'active' : ''}`;
  chip.textContent = month;
  chip.addEventListener('click', () => {
					clearSearchOnFilterChange();
					state.pagination.page = 1; 
  if (state.filters.month.includes(month)) {
  state.filters.month = state.filters.month.filter(m => m !== month);
  } else {
  state.filters.month.push(month);
  }
  updateFilters();
  renderCurrentView();
  });
  monthFilters.appendChild(chip);
  });
  
  // Render year filters if more than one year
  const showYearFilter = years.size > 1;
  yearFilterContainer.classList.toggle('hidden', !showYearFilter);
  state.hiddenFilters.delete('year');
  if (!showYearFilter) {
  state.hiddenFilters.add('year');
  }
  
  if (showYearFilter) {
  yearFilters.innerHTML = '';
  
  // Add "All" option first
  const allYearChip = document.createElement('div');
  allYearChip.className = `filter-chip ${state.filters.year.length === 0 ? 'active' : ''}`;
  allYearChip.textContent = 'All';
  allYearChip.addEventListener('click', () => {
					clearSearchOnFilterChange();
					state.pagination.page = 1; 
  state.filters.year = [];
  updateFilters();
  renderCurrentView();
  });
  yearFilters.appendChild(allYearChip);
  
  // Add individual year options
  Array.from(years).sort((a, b) => parseInt(b) - parseInt(a)).forEach(year => {
  const chip = document.createElement('div');
  chip.className = `filter-chip ${state.filters.year.includes(year) ? 'active' : ''}`;
  chip.textContent = year;
  chip.addEventListener('click', () => {
						clearSearchOnFilterChange();
						state.pagination.page = 1; 
  if (state.filters.year.includes(year)) {
  state.filters.year = state.filters.year.filter(y => y !== year);
  } else {
  state.filters.year.push(year);
  }
  updateFilters();
  renderCurrentView();
  });
  yearFilters.appendChild(chip);
  });
  }
  
  // Render day filters if both Saturday and Sunday races exist
  if (showDayFilter) {
  dayFilters.innerHTML = '';
  
  // Add "All" option first
  const allDayChip = document.createElement('div');
  allDayChip.className = `filter-chip ${state.filters.day.length === 0 ? 'active' : ''}`;
  allDayChip.textContent = 'All';
  allDayChip.addEventListener('click', () => {
					clearSearchOnFilterChange();
					state.pagination.page = 1; 
  state.filters.day = [];
  updateFilters();
  renderCurrentView();
  });
  dayFilters.appendChild(allDayChip);
  
  // Add individual day options
  const orderedDays = ['Saturday','Sunday'];
				orderedDays.filter(d => days.has(d)).forEach(day => {
  const chip = document.createElement('div');
  chip.className = `filter-chip ${state.filters.day.includes(day) ? 'active' : ''}`;
  chip.textContent = day;
  chip.addEventListener('click', () => {
						clearSearchOnFilterChange();
						state.pagination.page = 1; 
  if (state.filters.day.includes(day)) {
  state.filters.day = state.filters.day.filter(d => d !== day);
  } else {
  state.filters.day.push(day);
  }
  updateFilters();
  renderCurrentView();
  });
  dayFilters.appendChild(chip);
  });
  }
  
  // Set initial filter states
  updateFilterVisibility();
  }

  // Update filter UI
  function updateFilters() {
  // Distance filters
  document.querySelectorAll('#distanceFilters .filter-chip').forEach(chip => {
  const isAll = chip.textContent === 'All';
  const isActive = isAll ? state.filters.distance.length === 0 : state.filters.distance.includes(chip.textContent);
  chip.classList.toggle('active', isActive);
  });
  
  // Organizer filters
  document.querySelectorAll('#organizerFilters .filter-chip').forEach(chip => {
  const isAll = chip.textContent === 'All';
  const isActive = isAll ? state.filters.organizer.length === 0 : state.filters.organizer.includes(chip.textContent);
  chip.classList.toggle('active', isActive);
  });
  
  // Month filters
  document.querySelectorAll('#monthFilters .filter-chip').forEach(chip => {
  const isAll = chip.textContent === 'All';
  const isActive = isAll ? state.filters.month.length === 0 : state.filters.month.includes(chip.textContent);
  chip.classList.toggle('active', isActive);
  });
  
  // Year filters
  document.querySelectorAll('#yearFilters .filter-chip').forEach(chip => {
  const isAll = chip.textContent === 'All';
  const isActive = isAll ? state.filters.year.length === 0 : state.filters.year.includes(chip.textContent);
  chip.classList.toggle('active', isActive);
  });
  
  // Day filters
  document.querySelectorAll('#dayFilters .filter-chip').forEach(chip => {
  const isAll = chip.textContent === 'All';
  const isActive = isAll ? state.filters.day.length === 0 : state.filters.day.includes(chip.textContent);
  chip.classList.toggle('active', isActive);
  });
  }

  // Update filter visibility based on expanded state
        function updateFilterVisibility() {
            if (!APP_FEATURES_ENABLED) return;
            // Keep the user's visibility choices when new filter chips are loaded.
            Object.keys(state.expandedFilters).forEach(filter => {
                const content = document.getElementById(`${filter}Filters`);
                const header = document.querySelector(`.filter-header[data-filter="${filter}"]`);
                const section = header?.closest('.filter-section');
                if (section) {
                    section.classList.toggle('hidden', !state.filtersVisible || state.hiddenFilters.has(filter));
                }
                if (content && header) {
                    const expanded = Boolean(state.expandedFilters[filter]);
                    content.classList.toggle('hidden', !expanded);
                    header.querySelector('svg')?.classList.toggle('rotate-180', !expanded);
                }
            });
            const toggleRow = document.getElementById('filterToggleRow');
            const toggleHome = document.getElementById('filterToggleHome');
            const stickySlot = document.getElementById('stickyCollapsedFilters');
            if (state.filtersVisible) {
                if (toggleRow.previousElementSibling !== toggleHome) toggleHome.after(toggleRow);
            } else if (toggleRow.parentElement !== stickySlot) {
                stickySlot.appendChild(toggleRow);
            }
            toggleFiltersButton.setAttribute('aria-expanded', String(state.filtersVisible));
            toggleFiltersButton.innerHTML = `
                <span>${state.filtersVisible ? 'Hide All Filters' : 'Show All Filters'}</span>
                <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${state.filtersVisible ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'}" />
                </svg>
            `;
        }

  // Format date string
  function formatDate(dateStr) {
			if (!dateStr) return '';

			// Force a safe parse: "May 1, 2026" → "2026-05-01"
			const parsed = dateStr.replace(/(\w+)\s(\d+),\s(\d+)/, '$1 $2 $3');
			const date = new Date(parsed + ' 00:00:00');

			if (isNaN(date.getTime())) return dateStr;

			const formattedDate = date.toLocaleDateString('en-US', {
				year: 'numeric',
				month: 'long',
				day: 'numeric'
			});

			const dayName = date.toLocaleDateString('en-US', { weekday: 'long' });

			return `${formattedDate} (${dayName})`;
		}

  // Get category color class
  function getCategoryColorClass(category) {
  category = category.toLowerCase().trim();
  if (category.includes('100km')) return 'cat-100km';
  if (category.includes('75km')) return 'cat-75km';
  if (category.includes('50km')) return 'cat-50km';
  if (category.includes('42km')) return 'cat-42km';
  if (category.includes('32km')) return 'cat-32km';
  if (category.includes('25km')) return 'cat-25km';
  if (category.includes('21km') || category.includes('half')) return 'cat-21km';
  if (category.includes('16km')) return 'cat-16km';
  if (category.includes('10km')) return 'cat-10km';
  if (category.includes('5km')) return 'cat-5km';
  if (category.includes('3km')) return 'cat-3km';
  if (category.includes('2km')) return 'cat-2km';
  if (category.includes('1km')) return 'cat-1km';
  return 'cat-other';
  }

  // Get photographer class
  function getPhotographerClass(photographer) {
  const name = photographer.toLowerCase();
  if (name.trim().replace(/\s+/g, ' ') === 'official photographers') return 'photographer-official-status';
  if (name === 'race day photos') return 'photographer-race-day';
  if (name === 'race kit claiming photos') return 'photographer-race-kit';
  if (name.includes('cn creatives')) return 'photographer-cn';
  if (name.includes('ar sports')) return 'photographer-ar';
  if (name.includes('genuine sole')) return 'photographer-genuine';
  if (name.includes('humble runner')) return 'photographer-humble';
  if (name.includes('ph running')) return 'photographer-ph';
  if (name.includes('pinoy fitness')) return 'photographer-pinoy';
			if (name.includes('22pixels')) return 'photographer-22pixels';
			if (name.includes('running photographers')) return 'photographer-runningphotog';
			if (name.includes('run zion')) return 'photographer-zion';
			if (name.includes('bicolano runner')) return 'photographer-bicolano';
			if (name.includes('paksit photos')) return 'photographer-paksit';
			if (name.includes('pitik idols cebu')) return 'photographer-pitikidolscebu';
			if (name.includes('stefners photography')) return 'photographer-stefners';
			if (name.includes('nomad photography')) return 'photographer-nomad';
			if (name.includes('jm shutter')) return 'photographer-jmshutter';
			if (name.includes('cieb media')) return 'photographer-cieb';
			if (name.includes('fotopedia')) return 'photographer-fotopedia';
  return '';
  }


		
  // Generate search suggestions
  function generateSearchSuggestions() {
  const searchTerm = searchInput.value.toLowerCase().trim();
  if (!searchTerm) {
  searchSuggestions.classList.add('hidden');
  return;
  }
  
  const suggestions = new Set();
  const data = state.view === 'photos' ? state.photos : state.races;
  
  if (!Array.isArray(data)) {
  console.error('Invalid data format for suggestions');
  return;
  }
  
  // Month names for suggestions
  const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
  ];
  
  // Add month name suggestions if search term matches part of a month name
  monthNames.forEach(month => {
  if (month.toLowerCase().includes(searchTerm)) {
  suggestions.add(month);
  }
  });
			

						
  data.forEach(item => {
  const todayPH = getTodayPHStart();

				const name = state.view === 'photos' ? item.nameP : item.name;
				const location = state.view === 'photos' ? item.locationP : item.location;
				const distance = state.view === 'photos' ? item.distanceP : item.distance;
				const organizer = state.view === 'photos' ? '' : item.organizer;
				const date = state.view === 'photos' ? item.dateP : item.date;

				// ✅ Photos view: skip FUTURE races so they won't appear in suggestions
				if (state.view === 'photos' && date) {
					const itemDate = parseDatePHStart(date) || new Date(date);
					if (itemDate && !isNaN(itemDate.getTime()) && itemDate > todayPH) {
						return; // skip this item completely
					}
				}
  
  // Add race name suggestions
  const nameNorm = name ? name.toUpperCase() : '';
				if (nameNorm && nameNorm.toLowerCase().includes(searchTerm)) {
					suggestions.add(nameNorm);
				}
  
  // Add location suggestions
  const locNorm = normalizeLocation(location);
				if (locNorm && locNorm.toLowerCase().includes(searchTerm)) {
					suggestions.add(locNorm);
				}
  
  
  
  // Add date suggestions
  if (date) {
				  const itemDatePH = parseDatePHStart(date);
				  if (!itemDatePH) return;

				  // ✅ Photos view: DO NOT suggest future dates
				  if (state.view === 'photos' && itemDatePH > getTodayPHStart()) return;

				  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(itemDatePH);
				  const shortMonthName = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(itemDatePH);
				  const day = itemDatePH.getDate();
				  const year = itemDatePH.getFullYear();

				  const formattedDate = `${monthName} ${day}, ${year}`;

				  if (
					monthName.toLowerCase().includes(searchTerm) ||
					shortMonthName.toLowerCase().includes(searchTerm) ||
					formattedDate.toLowerCase().includes(searchTerm)
				  ) {
					suggestions.add(formattedDate);
					suggestions.add(monthName);
					suggestions.add(String(year)); // ✅ make year string
				  }
				}

				
				
  });
  
  // Limit suggestions to 5
  const limitedSuggestions = Array.from(suggestions).slice(0, 5);
  
  if (limitedSuggestions.length > 0) {
  searchSuggestions.innerHTML = '';
  limitedSuggestions.forEach(suggestion => {
  const item = document.createElement('div');
  item.className = 'suggestion-item';
  item.textContent = String(suggestion).toUpperCase();
  // Stop iOS from focusing the input (which triggers zoom)
					item.addEventListener('pointerdown', (e) => {
					  e.preventDefault();
					});

					item.addEventListener('click', (e) => {
					  e.preventDefault();

					  resetFiltersOnly();
					  searchInput.value = suggestion;
					  state.searchTerm = String(suggestion).trim();
					  searchSuggestions.classList.add('hidden');

					  // IMPORTANT: remove focus so Safari won't zoom
					  searchInput.blur();

					  if (state.view === 'photos') {
						loadPhotoData();
					  } else {
						renderCurrentView();
					  }
					});
  searchSuggestions.appendChild(item);
  });
  searchSuggestions.classList.remove('hidden');
  } else {
  searchSuggestions.classList.add('hidden');
  }
  }

  // Render races
  
  function setCalendarPage(p) {
    document.dispatchEvent(new Event('pixhero:page-navigation'));
		  state.pagination.page = p;

		  // ✅ works for both tabs
		  if (state.view === 'photos') renderPhotos();
		  else renderRaces();

		  // ✅ scroll to top (your sticky footer stays)
		  window.scrollTo({ top: 0, behavior: APP_FEATURES_ENABLED ? 'smooth' : 'auto' });
		}

  function renderCalendarPagination(totalItems) {
  const perPage = state.pagination.perPage;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  const currentPage = Math.min(state.pagination.page, totalPages);
  state.pagination.page = currentPage;

			paginationContainer.classList.toggle('pagination-single', totalItems <= perPage);

			if (totalItems <= perPage) {
			  paginationContainer.innerHTML = '';

			  const label = document.createElement('div');
			  label.textContent = 'Thank you for using the PixHero app';

			  const animations = [
				  'pixhero-fade',
				  'pixhero-slide-up',
				  'pixhero-slide-left',
				  'pixhero-slide-right',
				  'pixhero-scale',
				  'pixhero-zoom-rotate',
				  'pixhero-pop',
				  'pixhero-float',
				  'pixhero-blur-in'
				];

			  const randomAnimation = animations[Math.floor(Math.random() * animations.length)];
			  label.className = `pagination-empty poppins-black pixhero-fallback${APP_FEATURES_ENABLED ? ' ' + randomAnimation : ''}`;

			  paginationContainer.appendChild(label);
			  return;
			}

  paginationContainer.innerHTML = '';

  const info = document.createElement('div');
  info.className = 'pagination-info';
  info.textContent = `Page ${currentPage} of ${totalPages}`;
  paginationContainer.appendChild(info);
  const pageControls = document.createElement('div');
  pageControls.className = 'pagination-controls';
  paginationContainer.appendChild(pageControls);

  const prev = document.createElement('button');
  prev.className = 'pagination-button';
  prev.innerHTML = '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg><span>PREV</span>';
  prev.setAttribute('aria-label', 'Previous page');
  prev.title = 'Previous page';
  prev.disabled = currentPage === 1;
  prev.onclick = () => setCalendarPage(currentPage - 1);
  pageControls.appendChild(prev);

  // Show only 3 page buttons at a time
			const windowSize = 3;
			const half = Math.floor(windowSize / 2); // 1

			let start = Math.max(1, currentPage - half);
			let end = start + windowSize - 1;

			// if end exceeds totalPages, shift back
			if (end > totalPages) {
			  end = totalPages;
			  start = Math.max(1, end - windowSize + 1);
			}

			for (let i = start; i <= end; i++) {
			  const b = document.createElement('button');
			  b.className = 'pagination-button' + (i === currentPage ? ' active' : '');
			  b.textContent = i;
			  b.onclick = () => setCalendarPage(i);
			  pageControls.appendChild(b);
			}


  const next = document.createElement('button');
  next.className = 'pagination-button';
  next.innerHTML = '<span>NEXT</span><svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
  next.setAttribute('aria-label', 'Next page');
  next.title = 'Next page';
  next.disabled = currentPage === totalPages;
  next.onclick = () => setCalendarPage(currentPage + 1);
  pageControls.appendChild(next);
  }
		
		function setPhotosPage(p) {
    document.dispatchEvent(new Event('pixhero:page-navigation'));
  state.pagination.page = p;
  renderPhotos();
  // scroll to top pagination (safe even if sticky)
  window.scrollTo({ top: 0, behavior: APP_FEATURES_ENABLED ? 'smooth' : 'auto' });
}

function renderPhotosPagination(totalItems) {
  const perPage = state.pagination.perPage;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  const currentPage = Math.min(state.pagination.page, totalPages);
  state.pagination.page = currentPage;

  paginationContainer.classList.toggle('pagination-single', totalItems <= perPage);

  if (totalItems <= perPage) {
    paginationContainer.innerHTML = '';
    const label = document.createElement('div');
    label.className = 'pagination-empty poppins-black';
    label.textContent = 'Thank you for using the PixHero app';
    paginationContainer.appendChild(label);
    return;
  }

  paginationContainer.innerHTML = '';

  const info = document.createElement('div');
  info.className = 'pagination-info';
  info.textContent = `Page ${currentPage} of ${totalPages}`;
  paginationContainer.appendChild(info);
  const pageControls = document.createElement('div');
  pageControls.className = 'pagination-controls';
  paginationContainer.appendChild(pageControls);

  const prev = document.createElement('button');
  prev.className = 'pagination-button';
  prev.innerHTML = '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg><span>PREV</span>';
  prev.setAttribute('aria-label', 'Previous page');
  prev.title = 'Previous page';
  prev.disabled = currentPage === 1;
  prev.onclick = () => setPhotosPage(currentPage - 1);
  pageControls.appendChild(prev);

  const start = Math.max(1, Math.min(currentPage - 1, totalPages - 2));
  const end = Math.min(totalPages, start + 2);
  for (let i = start; i <= end; i++) {
    const b = document.createElement('button');
    b.className = 'pagination-button' + (i === currentPage ? ' active' : '');
    b.textContent = i;
    b.onclick = () => setPhotosPage(i);
    pageControls.appendChild(b);
  }

  const next = document.createElement('button');
  next.className = 'pagination-button';
  next.innerHTML = '<span>NEXT</span><svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
  next.setAttribute('aria-label', 'Next page');
  next.title = 'Next page';
  next.disabled = currentPage === totalPages;
  next.onclick = () => setPhotosPage(currentPage + 1);
  pageControls.appendChild(next);
}
    
function normalizeLocation(raw) {
  if (!raw) return raw;

  const v = String(raw).trim().toLowerCase();

  // MOA
  if (
    v === 'moa' ||
    v === 'mall of asia' ||
    v === 'mall of asia, pasay'
  ) return 'Mall of Asia, Pasay City';

  // Filinvest
  if (
    v === 'filinvest, alabang' ||
    v === 'filinvest, alabang, muntinlupa'
  ) return 'Filinvest, Alabang, Muntinlupa City';

  // Ayala
  if (v === 'ayala, makati') return 'Ayala, Makati City';

  // UP Diliman
  if (
    v === 'up diliman' ||
    v === 'up diliman, quezon'
  ) return 'UP Diliman, Quezon City';

   // Vermosa (include Imus variants)
	if (
	  v === 'vermosa' ||
	  v === 'vermosa cavite' ||
	  v === 'vermosa, cavite' ||
	  v === 'vermosa, cavite city' ||
	  v === 'vermosa imus cavite' ||
	  v === 'vermosa imus cavite city' ||
	  v === 'vermosa, cavite city' ||
	  v === 'vermosa imus' ||
	  v === 'vermosa, imus'
	) {
	  return 'Vermosa, Imus, Cavite';
	}

  // Quirino Grandstand
  if (
    v === 'quirino grandstand' ||
    v === 'quirino grandstand, manila city' ||
    v === 'Quirino Grandstand, MANILA'
  ) return 'Quirino Grandstand, City of Manila';

  // Fort Santiago
  if (
    v === 'fort santiago' ||
    v === 'fort santiago, intramuros' ||
    v === 'fort santiago, manila' ||
    v === 'fort santiago, manila city'
  ) return 'Fort Santiago, Intramuros, City of Manila';
  
  // Clark
  if (
    v === 'clark pampanga' ||
    v === 'clark, pampanga' 
  ) return 'Clark, Pampanga';

  return raw; // default
}

function normalizeKey(s) {
  return (s || '')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,]/g, '');
}

function normalizeLocation(rawLocation) {
  const s = normalizeKey(rawLocation);

  // Fort Santiago (multiple variants)
  if (
    s === 'fort santiago' ||
    s === 'fort santiago intramuros' ||
    s === 'fort santiago manila' ||
    s === 'fort santiago manila city' ||
    s === 'fort santiago, intramuros' ||
    s === 'fort santiago, manila' ||
    s === 'fort santiago, manila city'
  ) return 'Fort Santiago, Intramuros, City of Manila';

  // Quirino Grandstand
  if (
  (s.includes('quirino') && s.includes('grandstand')) ||
  s.includes('quirino grand stand')
	) {
	  return 'Quirino Grandstand, City of Manila';
	}

  // MOA
  if (
    s === 'moa' ||
    s === 'mall of asia' ||
    s === 'mall of asia pasay' ||
    s === 'mall of asia pasay city'||
    s === 'mall of asia, pasay' ||
    s === 'mall of asia, pasay city'
  ) return 'Mall of Asia, Pasay City';

  // Filinvest
  if (
    s === 'filinvest alabang' ||
    s === 'filinvest alabang muntinlupa' ||
    s === 'filinvest alabang muntinlupa city'||
    s === 'filinvest alabang, muntinlupa' ||
    s === 'filinvest alabang, muntinlupa city'
  ) return 'Filinvest, Alabang, Muntinlupa City';

  // Ayala Makati
  if (s === 'ayala makati' || s === 'ayala makati city' || s === 'ayala, makati city') 
  {
    return 'Ayala Avenue, Makati City';
  }

  // UP Diliman
  if (s === 'up diliman' || s === 'up diliman quezon' || s === 'up diliman, quezon') {
    return 'UP Diliman, Quezon City';
  }

  // Vermosa
  if (s === 'vermosa' || s === 'vermosa cavite' || s === 'vermosa cavite city'|| s === 'vermosa, cavite' || s === 'vermosa, cavite city') {
    return 'Vermosa, Imus, Cavite';
  }
  
  // Clark
  if (
    s === 'clark pampanga' ||
    s === 'clark, pampanga' 
  ) return 'Clark, Pampanga';


  // default (unchanged)
  return rawLocation;
}

function normalizeDistanceLabel(raw) {
  let s = (raw || '').toString().trim().replace(/\s+/g, ' ');
  if (!s) return s;

  // ✅ If it's not a "distance-like" label (ex: 2-Man Relay), leave it as-is
  // (no km/m, no pure number, no "k")
  const looksLikeDistance = /(\d)/.test(s) && (/\b(km|m)\b/i.test(s) || /\bk\b/i.test(s) || /^\d+(\.\d+)?$/.test(s));
  if (!looksLikeDistance && /relay/i.test(s)) return s;

  // Extract number (supports decimals like 2.5, 1.5)
  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return s;

  let numStr = numMatch[1];               // "2.5"
  numStr = numStr.replace(/\.0+$/, '');   // "2.0" -> "2"

  const hasKM = /\bkm\b/i.test(s) || /\bk\b/i.test(s);
  const hasM  = /\bm\b/i.test(s) && !hasKM;

  // DOG (keep number + "KM Dog")
  if (/dog/i.test(s)) {
    // default to 1 if weird formatting
    const n = numStr || '1';
    return `${n}KM Dog`;
  }

  // ✅ meters should stay meters (711M, 500M)
  if (hasM) return `${numStr}M`;

  // ✅ default to KM
  return `${numStr}KM`;
}


	
function renderRaces() {
  const filteredRaces = filterData(state.races, false);
			
  filteredRaces.sort((a, b) => {
			  const da = parseYMDToLocalMidnight(a.date);
			  const db = parseYMDToLocalMidnight(b.date);

			  const ta = da ? da.getTime() : -Infinity;
			  const tb = db ? db.getTime() : -Infinity;

			  // 1️⃣ Event Date (DESC)
			  if (ta !== tb) return tb - ta;

			  // 2️⃣ Alphabetical by race name (ASC)
			  const nameA = (a.name || '').toLowerCase();
			  const nameB = (b.name || '').toLowerCase();
			  return nameA.localeCompare(nameB);
			});
  
  const perPage = state.pagination.perPage;
  const totalItems = filteredRaces.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  if (state.pagination.page > totalPages) state.pagination.page = 1;

  const startIndex = (state.pagination.page - 1) * perPage;
  const endIndex = startIndex + perPage;
  const pageItems = filteredRaces.slice(startIndex, endIndex);

  renderCalendarPagination(totalItems);
    if (filteredRaces.length === 0) {
  raceList.innerHTML = `
  <div class="p-4 text-center text-gray-500">
  <svg xmlns="http://www.w3.org/2000/svg" class="h-12 w-12 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
  <p>No races match your filters</p>
  </div>
  `;
  return;
  }
  
  raceList.innerHTML = '';
  
  pageItems.forEach(race => {
  const card = document.createElement('div');
  card.className = 'race-card';
  
  // Race name and details
  const detailsSection = document.createElement('div');
  detailsSection.className = 'action-section';
  
  const raceName = document.createElement('h3');
  raceName.className = 'race-name poppins-black';
  raceName.textContent = race.name ? race.name.toUpperCase() : 'UNNAMED RACE';
  
  // Make race name clickable if website is available
  if (race.website) {
  raceName.addEventListener('click', () => {
  window.open(race.website, '_blank');
  });
  // raceName.style.cursor = 'pointer';
  }
  
  detailsSection.appendChild(raceName);
  
  if (race.location) {
  const location = document.createElement('div');
  location.className = 'race-detail';
  location.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
  <path stroke-linecap="round" stroke-linejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
  <path stroke-linecap="round" stroke-linejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
  ${normalizeLocation(race.location)}
  `;
  detailsSection.appendChild(location);
  }
  
  if (race.date) {
  const date = document.createElement('div');
  date.className = 'race-detail';
  date.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
  <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
  ${formatDate(race.date)}
  `;
  detailsSection.appendChild(date);
  }
  
  if (race.organizer) {
  const organizer = document.createElement('div');
  organizer.className = 'race-detail';
  organizer.textContent = `Organizer: ${race.organizer.toUpperCase()}`;
  detailsSection.appendChild(organizer);
  }
  
  card.appendChild(detailsSection);
  
  // Categories section with register button
  if (race.distance) {
  const categoriesSection = document.createElement('div');
  categoriesSection.className = 'categories-section';
  
  const categoriesDiv = document.createElement('div');
  categoriesDiv.className = 'flex flex-wrap flex-1';
  
  race.distance.split(',').forEach(category => {
					  const normalized = normalizeDistance(category.trim());

					  const chip = document.createElement('span');
					  chip.className = `category-chip ${getCategoryColorClass(normalized)}`;
					  chip.textContent = normalized;
					  categoriesDiv.appendChild(chip);
					});

  
  categoriesSection.appendChild(categoriesDiv);
  
  // Register button - Use status from JSON directly
  const registerButton = document.createElement('button');
  
  // Determine button type based on status
  let buttonType = 'register';
  let buttonText = 'REGISTER';
  
  if (race.status) {
  if (race.status === 'Register') {
  buttonType = 'register';
  buttonText = 'REGISTER';
  } else if (race.status === 'Event is Full') {
  buttonType = 'full';
  buttonText = 'EVENT IS FULL';
  } else if (race.status === 'Opening Soon') {
  buttonType = 'soon';
  buttonText = 'OPENING SOON';
  }
  }
  
  registerButton.className = `register-button ${buttonType}`;
					
  if (buttonType === 'full') {
						registerButton.innerHTML = `
							<button class="register-button full">
  <div class="btn-main-text">EVENT IS FULL</div>
  <div class="btn-sub-text">(View Details)</div>
							</button>
						`;
					} else {
						registerButton.textContent = buttonText;
					}
  
  if (race.website && buttonType !== 'soon') {
  registerButton.addEventListener('click', () => {
  window.open(race.website, '_blank');
  });
  }
  
  categoriesSection.appendChild(registerButton);
  card.appendChild(categoriesSection);
  }
  
  raceList.appendChild(card);
  });
			
			
  }

  // Render photos - show all data without filtering
  function renderPhotos() {
  if (!Array.isArray(state.photos) || state.photos.length === 0) {
  raceList.innerHTML = `
  <div class="p-4 text-center text-gray-500">
  <svg xmlns="http://www.w3.org/2000/svg" class="h-12 w-12 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
  <p>No photo data available</p>
  </div>
  `;
  return;
  }
			

  // Filter photos if search term exists
			let photosToDisplay = state.photos;

			// ✅ Remove FUTURE dates in PH time (today is based on Asia/Manila)
			const todayPH = getTodayPHMidnight();
			photosToDisplay = photosToDisplay.filter(photo => {
			  if (!photo.dateP) return true;
			  const d = parseYMDToLocalMidnight(photo.dateP);
			  if (!d) return true;
			  return d <= todayPH; // ✅ hide Jan 3, 2026+ when todayPH is Jan 2, 2026
			});

			// ---- SEARCH filter ----
			if (state.searchTerm) {
			  const searchLower = String(state.searchTerm).toLowerCase();
			  photosToDisplay = photosToDisplay.filter(photo => {
				return (
				  (photo.nameP && photo.nameP.toLowerCase().includes(searchLower)) ||
				  (photo.locationP && normalizeLocation(photo.locationP).toLowerCase().includes(searchLower)) ||
				  (photo.dateP && formatDate(photo.dateP).toLowerCase().includes(searchLower)) ||
				  (photo.distanceP && photo.distanceP.toLowerCase().includes(searchLower)) ||
				  (photo.listOfPhotogs && photo.listOfPhotogs.some(p => p.toLowerCase().includes(searchLower)))
				);
			  });
			}
  
  // ---- MONTH / YEAR filters (Photos view) ----
			photosToDisplay = photosToDisplay.filter(photo => {
			  if (!photo.dateP) return true;

			  const d = new Date(photo.dateP);
			  if (isNaN(d.getTime())) return true;

			  // Month
			  if (state.filters.month.length > 0) {
				const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(d);
				if (!state.filters.month.includes(monthName)) return false;
			  }

			  // Year
			  if (state.filters.year.length > 0) {
				const y = d.getFullYear().toString();
				if (!state.filters.year.includes(y)) return false;
			  }

			  return true;
			});
			
			if (photosToDisplay.length === 0) {
			  raceList.innerHTML = `
				<div class="p-4 text-center text-gray-500">
  <svg xmlns="http://www.w3.org/2000/svg" class="h-12 w-12 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
  <p>No races match your filters</p>
  </div>
			  `;
			  return;
			}
  
			raceList.innerHTML = '';
			
			photosToDisplay.sort((a, b) => {
			  const da = parseYMDToLocalMidnight(a.dateP);
			  const db = parseYMDToLocalMidnight(b.dateP);

			  const ta = da ? da.getTime() : -Infinity;
			  const tb = db ? db.getTime() : -Infinity;

			  if (ta !== tb) return tb - ta; // DESC

			  const na = (a.nameP || '').toLowerCase();
			  const nb = (b.nameP || '').toLowerCase();
			  return na.localeCompare(nb); // ASC
			});
			
			const perPage = state.pagination.perPage;
			const totalItems = photosToDisplay.length;
			const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
			if (state.pagination.page > totalPages) state.pagination.page = 1;

			const startIndex = (state.pagination.page - 1) * perPage;
			const endIndex = startIndex + perPage;
			const pageItems = photosToDisplay.slice(startIndex, endIndex);

				// ✅ render pagination for PHOTOS
				renderPhotosPagination(totalItems);

				// ✅ render only current page
				pageItems.forEach(photo => {
  const card = document.createElement('div');
  card.className = 'race-card';
  
  // Race name and details
  const detailsSection = document.createElement('div');
  detailsSection.className = 'action-section';
  
  const raceName = document.createElement('h3');
  raceName.className = 'race-name poppins-black';
  raceName.textContent = photo.nameP ? photo.nameP.toUpperCase() : 'UNNAMED RACE';
  detailsSection.appendChild(raceName);
  
  if (photo.dateP) {
  const date = document.createElement('div');
  date.className = 'race-detail';
  date.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
  <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
  ${formatDate(photo.dateP)}
  `;
  detailsSection.appendChild(date);
  }
  
  if (photo.locationP) {
  const location = document.createElement('div');
  location.className = 'race-detail';
  location.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
  <path stroke-linecap="round" stroke-linejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
  <path stroke-linecap="round" stroke-linejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
  ${normalizeLocation(photo.locationP)}
  `;
  detailsSection.appendChild(location);
  }
  
  card.appendChild(detailsSection);
				
			// ✅ ONE bottom block: photographers + results (NO distance chips)
			const bottomSection = document.createElement('div');
			bottomSection.className = 'categories-section photo-results-section';

			// Full-width photographers container
			const leftWrap = document.createElement('div');
			leftWrap.className = 'photo-photographers flex flex-col min-w-0';

			const newPhotoStatus = String(photo.photoStatus || '').trim().toLowerCase();
			const hasPhotoStatusFlow = newPhotoStatus === 'in-progress' || newPhotoStatus === 'available';
            let statusPhotographerName = 'Official Photographers';
            let statusPhotographerUrl = '';

			// Title
			if (photo.listOfPhotogs && Array.isArray(photo.listOfPhotogs) && photo.listOfPhotogs.length > 0) {
			  const photographersLabel = document.createElement('div');
			  photographersLabel.className = 'photographers-title poppins-black';
			  photographersLabel.textContent = 'LIST OF PHOTOGRAPHERS     ';

// Optional notesP from JSON
const notesP = typeof photo.notesP === 'string'
    ? photo.notesP.trim()
    : '';

let photographersNote = null;

if (notesP) {
    photographersNote = document.createElement('div');
    photographersNote.className = 'photographers-note';
    photographersNote.textContent = notesP;
}

			  const photographersInstruct = document.createElement('div');
			  photographersInstruct.className = 'photographers-instruct';
			  photographersInstruct.textContent = "Click the photographer's name to view photos";

			  const photographersContainer = document.createElement('div');
			  photographersContainer.className = 'flex flex-wrap gap-1 mt-1';

			  // hierarchy
				const photographerOrder = {
				  'Race Day Photos': -2,
				  'Race Kit Claiming Photos': -1,
				  'CN Creatives x Smooth x Stories': 1,
				  'CN Creatives x Smooth': 2,
				  'CN Creatives x Stories': 3,
				  'CN Creatives': 4,
				  'AR Sports PH': 5,
				  'Genuine Sole': 7,
				  'Humble Runner': -3,
				  'PH Running Overload': 8,
				  'Pinoy Fitness': 9,
				  'Bicolano Runner': 10,
				  'Running Photographers': 11,
				};
				
			  const photographerItems = photo.listOfPhotogs.map((p, i) => ({
				raw: p,
				name: normalizePhotographerName(p),
				url: (photo.photogsURL && Array.isArray(photo.photogsURL)) ? photo.photogsURL[i] : null
			  }));

			  photographerItems.sort((a, b) => {
				const orderA = photographerOrder[a.name] || 999;
				const orderB = photographerOrder[b.name] || 999;
				if (orderA !== orderB) return orderA - orderB;
				return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
			  });

              // Use the actual photographer name for the gated photo album.
              // Retain a distinct Humble Runner album when an Official album also exists.
              const photographerKey = p => String(p.raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
              const canonicalPhotoUrl = value => {
                if (typeof value !== 'string' || !value.trim()) return '';
                try {
                  const url = new URL(value.trim());
                  return /^(https?:)$/.test(url.protocol) ? url.href : '';
                } catch { return ''; }
              };
              const officialAlbum = photographerItems.find(p => photographerKey(p) === 'official photographers' && canonicalPhotoUrl(p.url));
              const officialAlbumUrl = officialAlbum ? canonicalPhotoUrl(officialAlbum.url) : '';
              const humbleAlbums = photographerItems.filter(p => p.name === 'Humble Runner');
              const humbleAlbum = humbleAlbums.find(p => canonicalPhotoUrl(p.url)) || humbleAlbums[0];
              if (!officialAlbumUrl && humbleAlbum) {
                statusPhotographerName = 'Humble Runner';
                statusPhotographerUrl = canonicalPhotoUrl(humbleAlbum.url);
              } else {
                statusPhotographerUrl = officialAlbumUrl;
              }
              const visiblePhotographerItems = hasPhotoStatusFlow ? photographerItems.filter(p => {
                if (photographerKey(p) === 'official photographers') return false;
                if (p.name === 'Humble Runner') {
                  const humbleUrl = canonicalPhotoUrl(p.url);
                  return Boolean(officialAlbumUrl && humbleUrl && humbleUrl !== officialAlbumUrl);
                }
                return true;
              }) : photographerItems;

              visiblePhotographerItems.forEach(p => {
				  const button = document.createElement('button');
				  button.className = `photographer-button ${getPhotographerClass(p.name)} mr-1 mb-1.5`;
				  button.textContent = p.name;

				  if (p.url) {
					button.addEventListener('click', () => {
					  const samePageDomains = [
						'photos.cncreatives.com',
						'photos.humblerunnerphoto.com',
						'photos.genuinesole.com',
						'photos.phrunningoverload.com',
						'photos.arsportsph.com'
					  ];

					  const openSamePage = samePageDomains.some(d => p.url.includes(d));

					  if (openSamePage) {
  sessionStorage.setItem('scrollY', window.scrollY);

  if (!APP_FEATURES_ENABLED) {
    showNavLoader();
  } else if (isIOS()) {
    // iOS → normal spinner only
    const navLoader = document.getElementById('navLoader');
    const navSpinner = document.getElementById('navSpinner');
    const navLottie = document.getElementById('navLottie');

    if (navLoader) navLoader.style.display = 'flex';
    if (navSpinner) navSpinner.style.display = 'block';
    if (navLottie) navLottie.style.display = 'none';
  } else {
    showNavLoader();
  }

  setTimeout(() => {
    window.location.href = p.url;
  }, 50);

} else {
  window.open(p.url, '_blank');
}


					});

				  }

				  photographersContainer.appendChild(button);
				});


leftWrap.appendChild(photographersLabel);

if (photographersNote) {
    leftWrap.appendChild(photographersNote);
}
			// small line gap
			const spacer = document.createElement('div');
			spacer.style.height = '1px';
			leftWrap.appendChild(spacer);

			//leftWrap.appendChild(photographersInstruct);
			//leftWrap.appendChild(spacer);
			  leftWrap.appendChild(photographersContainer);
			}

            // Opt-in race photo flow; display the selected photographer and its existing color.
            if (hasPhotoStatusFlow) {
              let newPhotogsContainer = leftWrap.querySelector('.flex.flex-wrap');
              if (!newPhotogsContainer) {
                const label = document.createElement('div');
                label.className = 'photographers-title poppins-black';
                label.textContent = 'LIST OF PHOTOGRAPHERS';
                leftWrap.appendChild(label);
                newPhotogsContainer = document.createElement('div');
                newPhotogsContainer.className = 'flex flex-wrap gap-1 mt-1';
                leftWrap.appendChild(newPhotogsContainer);
              }
              const officialButton = document.createElement('button');
              officialButton.type = 'button';
              const statusPhotographerClass = statusPhotographerName === 'Humble Runner'
                ? getPhotographerClass(statusPhotographerName) : 'photographer-official-status';
              officialButton.className = `photographer-button ${statusPhotographerClass} mr-1 mb-1.5`;
              officialButton.textContent = statusPhotographerName;
              officialButton.addEventListener('click', () => {
                if ((statusPhotographerName === 'Official Photographers' && newPhotoStatus === 'available') ||
                    (statusPhotographerName === 'Humble Runner' && !window.PIXHERO_PHOTO_ACCESS.humbleRunnerPopup)) {
                  // Bypass the form and notification API while direct access is enabled.
                  if (!statusPhotographerUrl) {
                    window.alert('The race photo link is not available yet. Please try again later.');
                    return;
                  }
                  try { sessionStorage.setItem('scrollY', String(window.scrollY)); } catch {}
                  window.location.assign(statusPhotographerUrl);
                  return;
                }
                window.openRaceNotification(photo, 'photos', newPhotoStatus, statusPhotographerUrl);
              });
              // Keep Humble Runner first in both direct-link and photo-access modes.
              if (statusPhotographerName === 'Humble Runner') {
                newPhotogsContainer.prepend(officialButton);
              } else {
                newPhotogsContainer.appendChild(officialButton);
              }
            }

			// Results button below photographers
			const resultsStatus = typeof photo.resultsStatus === 'string'
			  ? photo.resultsStatus.trim()
			  : '';

			let resultsButton = null;
			
			const normalizedPhotogs = Array.isArray(photo.listOfPhotogs)
			  ? photo.listOfPhotogs.map(p => normalizePhotographerName(p))
			  : [];

			const resultsProviderLabel =
			  normalizedPhotogs.includes('CN Creatives x Smooth x Stories') ? 'CN CREATIVES x SMOOTH x STORIES' :
			  normalizedPhotogs.includes('CN Creatives x Smooth Finish') ? 'CN CREATIVES x SMOOTH' :
			  normalizedPhotogs.includes('CN Creatives x Stories') ? 'CN CREATIVES x STORIES' :
			  'CN CREATIVES';
			
			// If results URL exists, show VIEW RESULTS
				if (photo.resultsURL) {
				  resultsButton = document.createElement('button');
				  resultsButton.className = 'register-button results';
				  resultsButton.textContent = 'VIEW RESULTS';

				  resultsButton.addEventListener('click', () => {
					window.open(photo.resultsURL, '_blank');
				  });
				}

				// Pending
				else if (resultsStatus === 'Pending') {
				  resultsButton = document.createElement('button');
				  resultsButton.className = 'register-button soon';
				  resultsButton.textContent = 'PENDING RESULTS';
				  resultsButton.disabled = true;
				}

				// No Result
				else if (resultsStatus === 'No Result') {
				  resultsButton = document.createElement('button');
				  resultsButton.className = 'register-button no-results';
				  resultsButton.textContent = 'NO RESULTS';
				  resultsButton.disabled = true;
				}

				// assemble
				bottomSection.appendChild(leftWrap);

				{
  const resultsAction = document.createElement('div');
  resultsAction.className = 'photo-results-action' +
  (leftWrap.childElementCount ? ' has-photographers' : '');
  if (resultsButton) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.8');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = resultsButton.classList.contains('results')
  ? '<path d="M8 21h8m-4-4v4M7 4h10v6a5 5 0 0 1-10 0V4Zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4"/>'
  : resultsStatus === 'No Result'
  ? '<circle cx="12" cy="12" r="9"/><path d="M6 18 18 6"/>'
  : '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
  resultsButton.prepend(icon);
  resultsAction.appendChild(resultsButton);
  }
  // Display the same eligible personalization buttons on all platforms.
  // Race availability controls the action shown when personalization is pending.
  const pendingPersonalization = String(photo.personalizationStatus || '').trim().toLowerCase() === 'in-progress';
  const isDesktopBrowserTest = !APP_FEATURES_ENABLED &&
    !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') &&
    !(navigator.userAgentData && navigator.userAgentData.mobile) &&
    !(/Mac/i.test(navigator.platform || '') && navigator.maxTouchPoints > 1);
  const allowMcDonaldsDesktopTest = ALLOW_MCDONALDS_DESKTOP_PENDING_TEST && isDesktopBrowserTest &&
    /mcdonalds\s+stripes\s+run/i.test(String(photo.nameP || '').replace(/['’]/g, '')) &&
    String(photo.personalizationMode || '').trim().toLowerCase() === 'fun-run';
  const funRunAvailable = String(photo.personalizationMode || '').trim().toLowerCase() === 'fun-run' &&
    String(photo.personalizationStatus || '').trim().toLowerCase() === 'available';
  const showFinisherPhoto = pendingPersonalization || funRunAvailable ||
    (typeof photo.resultsCsv === 'string' && photo.resultsCsv.trim() !== '');
  if (showFinisherPhoto) {
    const finisherButton = document.createElement('button');
    finisherButton.type = 'button';
    finisherButton.className = 'register-button finisher-trigger';
    finisherButton.textContent = 'PERSONALIZE MY PHOTO';
    const finisherIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    finisherIcon.setAttribute('viewBox', '0 0 24 24');
    finisherIcon.setAttribute('fill', 'none');
    finisherIcon.setAttribute('stroke', 'currentColor');
    finisherIcon.setAttribute('stroke-width', '2');
    finisherIcon.setAttribute('stroke-linecap', 'round');
    finisherIcon.setAttribute('stroke-linejoin', 'round');
    finisherIcon.setAttribute('aria-hidden', 'true');
    finisherIcon.innerHTML = '<path d="M16 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8"/><path d="M18 2v6m-3-3h6"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="m3 17 5-5 4 4 4-4 5 5"/>';
    finisherButton.prepend(finisherIcon);
    finisherButton.addEventListener('click', () => {
      if (isAndroidPersonalizationRestricted()) {
        window.openFinisherAppPrompt();
        return;
      }
      if (pendingPersonalization && !ALLOW_PENDING_PERSONALIZATION && !allowMcDonaldsDesktopTest) {
        window.openRaceNotification(photo, 'results', 'in-progress'); return;
      }
      openFinisherEditor(photo.nameP || 'Race', photo.dateP ? formatDate(photo.dateP) : '', photo.organizer, photo.resultsCsv, { requireInitialName: pendingPersonalization, personalizationMode: photo.personalizationMode, funRunCategories: photo.funRunCategories, routeGpx: photo.routeGpx, routeColors: photo.routeColors, routeColor: photo.routeColor, categoryColor: photo.categoryColor, categoryTextColor: photo.categoryTextColor, watermarkPortrait: photo.watermarkPortrait, watermarkLandscape: photo.watermarkLandscape, watermarkPortraitDark: photo.watermarkPortraitDark, watermarkLandscapeDark: photo.watermarkLandscapeDark, watermarkPortraitWhite: photo.watermarkPortraitWhite, watermarkLandscapeWhite: photo.watermarkLandscapeWhite, watermarkPosition: photo.watermarkPosition, watermarkPositionPortrait: photo.watermarkPositionPortrait, watermarkPositionLandscape: photo.watermarkPositionLandscape, watermarkToggleEdge: photo.watermarkToggleEdge, watermarkToggleEdgePortrait: photo.watermarkToggleEdgePortrait, watermarkToggleEdgeLandscape: photo.watermarkToggleEdgeLandscape, finisherFields: photo.finisherFields, location: photo.locationP, resultsPositionPortrait: photo.resultsPositionPortrait, resultsPositionLandscape: photo.resultsPositionLandscape, resultsScalePortrait: photo.resultsScalePortrait, resultsScaleLandscape: photo.resultsScaleLandscape, showRaceName: photo.showRaceName, showDate: photo.showDate, showLocation: photo.showLocation, showDivider: photo.showDivider, poweredByPositionPortrait: photo.poweredByPositionPortrait, poweredByPositionLandscape: photo.poweredByPositionLandscape, poweredByOffsetXPortrait: photo.poweredByOffsetXPortrait, poweredByOffsetYPortrait: photo.poweredByOffsetYPortrait, poweredByOffsetXLandscape: photo.poweredByOffsetXLandscape, poweredByOffsetYLandscape: photo.poweredByOffsetYLandscape, footerTextAlignLandscape: photo.footerTextAlignLandscape, poweredByAlignRaceNameTopPortrait: photo.poweredByAlignRaceNameTopPortrait, elementsOffsetYPortrait: photo.elementsOffsetYPortrait, elementsOffsetYLandscape: photo.elementsOffsetYLandscape });
    });
    resultsAction.appendChild(finisherButton);
  }
  if (!pendingPersonalization && typeof photo.resultsURL === 'string' && photo.resultsURL.trim() && typeof photo.certificate === 'string' && photo.certificate.trim() && typeof photo.resultsCsv === 'string' && photo.resultsCsv.trim()) {
    const certificateButton = document.createElement('button');
    certificateButton.type = 'button'; certificateButton.className = 'register-button certificate-trigger';
    certificateButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4M6 7h12M6 10h4"/><circle cx="12" cy="15" r="4"/><path d="m9 18-1 4 4-2 4 2-1-4"/></svg>Digital Certificate';
    certificateButton.onclick = () => window.openCertificateEditor(photo);
    resultsAction.appendChild(certificateButton);
  }
  if (resultsAction.childElementCount) bottomSection.appendChild(resultsAction);
  }

  card.appendChild(bottomSection);
  raceList.appendChild(card);
				

			
  });
  }

  // Filter data based on current filters - only used for races view
  function filterData(data, isPhotos) {
  if (!Array.isArray(data)) {
  console.error('Invalid data format: expected an array, got', typeof data);
  return [];
  }
  
  // For photos view, return all data without filtering
  const todayPH = getTodayPHStart();

			return data.filter(item => {
			  const name = isPhotos ? item.nameP : item.name;
				const date = isPhotos ? item.dateP : item.date;
				const location = isPhotos ? item.locationP : item.location;
				const distance = isPhotos ? item.distanceP : item.distance;
				const organizer = isPhotos ? '' : item.organizer;

			  // ✅ Date filter using PH time
			  if (date) {
				const itemDatePH = parseDatePHStart(date);
				if (itemDatePH) {
				  if (isPhotos) {
					// Photos view: show only today/past
					if (itemDatePH > todayPH) return false;
				  } else {
					// Calendar view: show only today/future
					if (itemDatePH < todayPH) return false;
				  }
				}
			  }
  
  // Search term filter
  if (state.searchTerm) {
  const searchLower = String(state.searchTerm).toLowerCase();
					
					const dayNames = ['sunday','saturday'];
					const dayName = date && !isNaN(new Date(date).getTime())
						? dayNames[new Date(date).getDay()]
						: '';
  
  const rawSearch = state.searchTerm.trim();
					const looksLikeDistance = /^\d+(?:\.\d+)?\s*(km|k|m)?(\s|$)/i.test(rawSearch);

					// for "2-MAN RELAY" vs "2 man relay" matching
					const searchTextNorm = rawSearch
					  .toLowerCase()
					  .replace(/[-_]+/g, ' ')
					  .replace(/\s+/g, ' ')
					  .trim();

					const matchesSearch =
					  // ✅ IMPORTANT: if search looks like a distance, do NOT match race name (prevents 1KM matching 21KM in name)
					  (!looksLikeDistance && name && name.toLowerCase().includes(searchLower)) ||

					  (location && location.toLowerCase().includes(searchLower)) ||
					  (organizer && organizer.toLowerCase().includes(searchLower)) ||

					  // ✅ Distance/category match (supports BOTH: numeric distances + text categories like 2-MAN RELAY)
					  (() => {
						if (!distance) return false;

						// If user typed a real distance (e.g., 1KM / 500M), use your “safe distance” logic
						if (looksLikeDistance) {
  const sDist = normalizeDistance(rawSearch);
  const tokens = distance.split(',').map(d => normalizeDistance(d));

  // exact token match OR "1KM" matches "1KM Dog" (prefix + space)
  return tokens.some(t => t === sDist || t.startsWith(sDist + ' '));
						}

						// If user typed a text category (e.g., "2-MAN RELAY"), match against raw distance tokens (normalized text)
						const tokensRaw = distance.split(',').map(d => (d || '').trim()).filter(Boolean);
						return tokensRaw.some(t => {
  const tNorm = t
							.toLowerCase()
							.replace(/[-_]+/g, ' ')
							.replace(/\s+/g, ' ')
							.trim();
  return tNorm.includes(searchTextNorm);
						});
					  })() ||

					  (dayName && dayName.includes(searchLower));

  
  // Check for date matches in various formats
  let matchesDate = false;
  if (date) {
  const itemDate = new Date(date);
  if (!isNaN(itemDate.getTime())) {
  // Format the date in various ways to match against search
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 
  'july', 'august', 'september', 'october', 'november', 'december'];
  const shortMonthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  
  const month = itemDate.getMonth();
  const day = itemDate.getDate();
  const year = itemDate.getFullYear();
  const shortYear = year % 100;
  
  // Various date formats
  const dateFormats = [
  `${monthNames[month]} ${day}`,
  `${shortMonthNames[month]} ${day}`,
  `${month + 1}/${day}`,
  `${month + 1}-${day}`,
  `${month + 1}/${day}/${year}`,
  `${month + 1}/${day}/${shortYear}`,
  `${month + 1}-${day}-${year}`,
  `${month + 1}-${day}-${shortYear}`,
  `${day}/${month + 1}`,
  `${day}-${month + 1}`,
  `${day}/${month + 1}/${year}`,
  `${day}/${month + 1}/${shortYear}`,
  `${day}-${month + 1}-${year}`,
  `${day}-${month + 1}-${shortYear}`,
  `${monthNames[month]} ${day}, ${year}`,
  `${shortMonthNames[month]} ${day} ${year}`
  ];
  
  // Add padding variations
  const paddedMonth = (month + 1).toString().padStart(2, '0');
  const paddedDay = day.toString().padStart(2, '0');
  
  dateFormats.push(
  `${paddedMonth}/${paddedDay}`,
  `${paddedMonth}-${paddedDay}`,
  `${paddedMonth}/${paddedDay}/${year}`,
  `${paddedMonth}/${paddedDay}/${shortYear}`,
  `${paddedMonth}-${paddedDay}-${year}`,
  `${paddedMonth}-${paddedDay}-${shortYear}`
  );
							
  dateFormats.push(
  `${year}`,
  `${shortYear}`
							);
  matchesDate = dateFormats.some(format =>
							format.toLowerCase().includes(searchLower)
							);
							
							// Allow searching by just the year (e.g., "2026")
							if (`${year}`.includes(searchLower) || `${shortYear}` === searchLower) {
							matchesDate = true;
							}
  
  // Also check if search is just the month name
  if (monthNames[month].includes(searchLower) || shortMonthNames[month].includes(searchLower)) {
  matchesDate = true;
  }
  }
  }
  
  if (!matchesSearch && !matchesDate) return false;
  }
  
  // Distance filter
  if (state.filters.distance.length > 0 && distance) {
				  const itemDistances = distance
					.split(',')
					.map(d => normalizeDistance(d.trim())); // ✅ normalize JSON distances

				  if (!itemDistances.some(d => state.filters.distance.includes(d))) {
					return false;
				  }
				}
  
  // Organizer filter
  if (state.filters.organizer.length > 0) {
  const normalizedOrganizer = normalizeOrganizerName(organizer);
  
  if (state.filters.organizer.includes('Others')) {
  if (['RUNRIO', 'HYVESPORTS', 'PINOY FITNESS', 'SMOKE10', 'GREEN MEDIA'].includes(normalizedOrganizer) && 
  !state.filters.organizer.includes(normalizedOrganizer)) {
  return false;
  }
  } else if (!state.filters.organizer.includes(normalizedOrganizer)) {
  return false;
  }
  }
  
  // Month filter
  if (state.filters.month.length > 0 && date) {
  const itemDate = new Date(date);
  if (!isNaN(itemDate.getTime())) {
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(itemDate);
  if (!state.filters.month.includes(monthName)) {
  return false;
  }
  }
  }
  
  // Year filter
  if (state.filters.year.length > 0 && date) {
  const itemDate = new Date(date);
  if (!isNaN(itemDate.getTime())) {
  const year = itemDate.getFullYear().toString();
  if (!state.filters.year.includes(year)) {
  return false;
  }
  }
  }
  
  // Day filter
  if (state.filters.day.length > 0 && date) {
  const itemDate = new Date(date);
  if (!isNaN(itemDate.getTime())) {
  const day = itemDate.getDay();
  const dayName = day === 6 ? 'Saturday' : day === 0 ? 'Sunday' : '';
  if (!state.filters.day.includes(dayName)) {
  return false;
  }
  }
  }
  
  return true;
  });
  }

  // Toggle view between photos and calendar
			function toggleView() {
  state.view = state.view === 'photos' ? 'calendar' : 'photos';
  headerTitle.textContent = state.view === 'photos' ? 'Race Photos & Results' : 'Race Calendar - PixHero';
  toggleViewButton.textContent = state.view === 'photos' ? 'Race Calendar - PixHero' : 'Race Photos & Results';
  toggleViewButton.className = state.view === 'photos' ? 'toggle-button calendar flex items-center' : 'toggle-button photos flex items-center';
  
  // Show/hide filters based on view
  filtersContainer.style.display = !APP_FEATURES_ENABLED || state.view === 'photos' ? 'none' : 'block';
  
  // Update toggle button icon
  if (state.view === 'photos') {
  toggleViewButton.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
  Race Calendar - PixHero
  `;
  } else {
  toggleViewButton.innerHTML = `
  <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
  Race Photos & Results
  `;
  }
  
  // Reset filters and search
  state.filters = {
  distance: [],
  organizer: [],
  month: [],
  year: [],
  day: []
  };
  state.searchTerm = '';
  searchInput.value = '';
  searchSuggestions.classList.add('hidden');
  
  loadData();
  }

  // Render current view based on state
  function renderCurrentView() {
  if (state.view === 'photos') {
  renderPhotos();
  } else {
  renderRaces();
  }
  }
		
		function resetFiltersOnly() {
			state.filters = {
				distance: [],
				organizer: [],
				month: [],
				year: [],
				day: []
			};

			// optional but recommended: go back to page 1 after new search
			if (state.pagination) state.pagination.page = 1;

			updateFilters(); // updates UI chips to "All"
		}

  // Reset to default state
  function resetToDefault() {
  state.filters = {
  distance: [],
  organizer: [],
  month: [],
  year: [],
  day: []
  };
  state.searchTerm = '';
  searchInput.value = '';
  searchSuggestions.classList.add('hidden');
  state.pagination.page = 1;
  updateFilters();
  
  // If in photos view, fetch fresh data when refreshing
  if (state.view === 'photos') {
  return loadPhotoData();
  } else {
  return loadData();
  }
  }
		

  // Event listeners
  //toggleViewButton.addEventListener('click', toggleView);
  
  refreshButton.addEventListener('click', async () => {
  document.dispatchEvent(new Event('pixhero:refresh-start'));
  try {
  await resetToDefault();
  } finally {
  document.dispatchEvent(new Event('pixhero:refresh-end'));
  }
  });
  
  searchInput.addEventListener('input', (e) => {
  generateSearchSuggestions();
  });
  
		searchInput.addEventListener('keydown', (e) => {
		  if (e.key === 'Enter') {
			resetFiltersOnly();               //  reset ALL filters to "All"
			state.pagination.page = 1; 
			state.searchTerm = searchInput.value;
			searchSuggestions.classList.add('hidden');

			updateFilters(); // refresh chip UI (All becomes active)

			// Apply search term
			state.searchTerm = searchInput.value.trim();
			searchSuggestions.classList.add('hidden');

			// Re-render
			if (state.view === 'photos') {
			  loadPhotoData();
			} else {
			  renderCurrentView();
			}
		  }
		});
  
  // Close suggestions when clicking outside
  document.addEventListener('click', (e) => {
  if (!searchInput.contains(e.target) && !searchSuggestions.contains(e.target)) {
  searchSuggestions.classList.add('hidden');
  }
  });
  
  // Toggle all filters
  toggleFiltersButton.addEventListener('click', () => {
    if (!APP_FEATURES_ENABLED) return;
    state.filtersVisible = !state.filtersVisible;
    saveFilterVisibility(state.filtersVisible);
    updateFilterVisibility();
  });

  // Filter section toggle handlers
  document.querySelectorAll('.filter-header').forEach(header => {
  header.addEventListener('click', () => {
  if (!APP_FEATURES_ENABLED) return;
  const filterName = header.getAttribute('data-filter');
  state.expandedFilters[filterName] = !state.expandedFilters[filterName];
  updateFilterVisibility();
  });
  });

  // Initialize
  loadData();

// Clear the navigation overlay if returning from an external album.
window.addEventListener('pageshow', () => {
  const navLoader = document.getElementById('navLoader');
  if (navLoader) navLoader.style.display = 'none';
});

    