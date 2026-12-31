const $$ = selector => [...document.querySelectorAll(selector)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Start on the tab for the reader's own computer.
const system = /Win/.test(navigator.platform) ? 'windows' : /Linux/.test(navigator.platform) && !/Android/.test(navigator.userAgent) ? 'linux' : 'mac';
document.querySelector(`[name=system][value=${system}]`).checked = true;

async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch { button.textContent = 'Select it and copy by hand'; }
  button.disabled = true;
  setTimeout(() => { button.textContent = label; button.disabled = false; }, 1500);
}
for (const box of $$('.code')) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'copy'; button.textContent = 'Copy';
  button.addEventListener('click', () => copy(box.querySelector('code').textContent.trimEnd(), button));
  box.classList.add('copies'); box.append(button);
}
for (const button of $$('.asks button')) button.addEventListener('click', () => copy(button.textContent, button));

// The contents list is folded away on small screens, where it sits above the guide.
const contents = document.querySelector('.toc'), narrow = matchMedia('(max-width: 1080px)');
const fold = () => { contents.open = !narrow.matches; };
narrow.addEventListener('change', fold); fold();
contents.addEventListener('click', event => { if (narrow.matches && event.target.closest('a')) contents.open = false; });

const links = new Map($$('.toc a').map(link => [link.hash.slice(1), link])), parts = [...links.keys()].map(id => document.getElementById(id));
const pip = document.querySelector('.track .pip');
let last = scrollY, resting, shown;
function read() {
  const now = scrollY, end = document.documentElement.scrollHeight - innerHeight;
  pip.style.setProperty('--read', end > 0 ? Math.min(1, now / end) : 0);
  if (now !== last && !calm.matches) {
    pip.classList.replace('sleep', 'walk'); pip.classList.toggle('right', now > last);
    clearTimeout(resting); resting = setTimeout(() => pip.classList.replace('walk', 'sleep'), 250);
  }
  last = now;
  const here = parts.findLast(part => part.getClientRects().length && part.getBoundingClientRect().top < 160);
  for (const [id, link] of links) link.classList.toggle('here', id === here?.id);
  // Keep the current part in sight when the list is taller than the window.
  if (here && here !== shown) { shown = here; contents.scrollTop = links.get(here.id).offsetTop - contents.clientHeight / 2; }
}
addEventListener('scroll', read, { passive: true }); addEventListener('resize', read); read();

const films = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting && !calm.matches) target.play().catch(() => {}); else target.pause();
}, { threshold: 0.35 });
for (const film of $$('video')) films.observe(film);

const rising = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting) { target.classList.add('in'); rising.unobserve(target); }
}, { rootMargin: '0px 0px -6% 0px' });
for (const part of $$('.level > *, .step > *, .block > *, .pick > h3, .pick > fieldset, .hero-in > *')) { part.classList.add('rise'); rising.observe(part); }
document.documentElement.classList.add('js');
