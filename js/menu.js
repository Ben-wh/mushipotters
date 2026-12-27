// Phone menu: the hamburger opens a full-screen list; a link, the button again or Escape closes it.
const root = document.documentElement;
const burger = document.querySelector('.burger');
const menu = document.getElementById('menu');

function setOpen(open) {
  // next frame, so the fade and the pot drawing start from their closed state
  requestAnimationFrame(() => root.classList.toggle('menu-open', open));
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
}

burger.addEventListener('click', () => setOpen(!root.classList.contains('menu-open')));
menu.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && root.classList.contains('menu-open')) { setOpen(false); burger.focus(); }
});
// back on a wide screen the menu has no place: close it
matchMedia('(min-width: 821px)').addEventListener('change', (e) => { if (e.matches) setOpen(false); });
