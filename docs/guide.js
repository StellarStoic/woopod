import { setupDocDetails } from '../doc-details.mjs';

const sections = [...document.querySelectorAll('section')];
const links = [...document.querySelectorAll('nav a')];
const menu = document.querySelector('aside details');
const mobile = matchMedia('(max-width:800px)');
const search = document.querySelector('input');
const status = document.querySelector('[role=status]');
const items = [...document.querySelectorAll('.doc-item')];
const setDocExpanded = setupDocDetails(items);
const entries = [...document.querySelectorAll('article, .navigation-icons, #start')];
const index = entries.map(item => [item, [item.dataset.search, item.textContent,
  item.closest('section').querySelector('h2,h1').textContent].join(' ').toLowerCase()]);
const autoExpanded = new Set();

function filter() {
  const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const folders = document.querySelector('.folder-list');
  const rows = [...folders.querySelectorAll('tbody tr')];
  const matched = rows.filter(row => terms.length && terms.every(term => row.textContent.toLowerCase().includes(term)));
  rows.forEach(row => { row.hidden = matched.length > 0 && !matched.includes(row); });
  folders.open = matched.length > 0 || location.hash === '#artwork-folders';
  let count = 0;
  for (const [item, text] of index) {
    item.hidden = !terms.every(term => text.includes(term));
    if (!item.hidden) count++;
    if (terms.length && !item.hidden && item.classList.contains('has-more') && !item.classList.contains('is-expanded')) {
      setDocExpanded(item, true);
      autoExpanded.add(item);
    }
  }
  if (!terms.length) {
    autoExpanded.forEach(item => setDocExpanded(item, false));
    autoExpanded.clear();
  }
  for (const section of sections.slice(1)) {
    section.hidden = !section.querySelector('article:not([hidden]), .navigation-icons:not([hidden])');
  }
  status.hidden = !terms.length;
  status.textContent = count ? count + (count === 1 ? ' result' : ' results') : 'No results. Try a shorter search.';
  menu.open = !mobile.matches;
  window.scrollTo(0, 0);
  markTopic();
}

function markTopic() {
  const visible = sections.filter(section => !section.hidden);
  const current = visible.filter(section => section.getBoundingClientRect().top <= 165).at(-1) || visible[0];
  for (const link of links) {
    if (link.hash === '#' + current?.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function navigate() {
  menu.open = !mobile.matches;
  if (search.value) { search.value = ''; filter(); }
  if (location.hash === '#artwork-folders') document.querySelector('.folder-list').open = true;
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
  markTopic();
}

document.querySelector('nav').addEventListener('click', event => {
  if (event.target.closest('a')) {
    if (search.value) { search.value = ''; filter(); }
    menu.open = !mobile.matches;
  }
});
mobile.addEventListener('change', () => { menu.open = !mobile.matches; });
window.addEventListener('hashchange', navigate);
window.addEventListener('scroll', markTopic, { passive: true });
search.addEventListener('input', filter);
navigate();
if (matchMedia('(prefers-reduced-motion: reduce)').matches)
  document.querySelectorAll('.icon-card svg').forEach(icon => icon.pauseAnimations?.());
