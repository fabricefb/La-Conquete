import { useCallback, useEffect, useRef, useState } from 'react';

export function useReveal<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { setVisible(true); obs.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -60px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { ref, visible };
}

/**
 * Écrit la progression de la section dans la fenêtre (0 = entre par le bas,
 * 1 = sort par le haut) en variable CSS. Les couches se déplacent alors en CSS
 * pur : aucun re-render React et aucun travail hors écran.
 *
 * Retourne une ref-callback : les sections pilotées par des données arrivent
 * après le premier rendu, et une ref objet laisserait l'effet tourner à vide.
 */
export function useScrollProgress<T extends HTMLElement = HTMLDivElement>(varName = '--scroll-p') {
  const [node, setNode] = useState<T | null>(null);
  const ref = useCallback((el: T | null) => setNode(el), []);

  useEffect(() => {
    if (!node) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let onScreen = false;

    const update = () => {
      const rect = node.getBoundingClientRect();
      const travel = rect.height + window.innerHeight;
      const p = travel > 0 ? (window.innerHeight - rect.top) / travel : 0;
      node.style.setProperty(varName, Math.min(1, Math.max(0, p)).toFixed(4));
    };

    const schedule = () => {
      if (!onScreen) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };

    const obs = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        if (onScreen) update();
      },
      { rootMargin: '150px 0px' },
    );
    obs.observe(node);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();

    return () => {
      obs.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(raf);
    };
  }, [node, varName]);

  return ref;
}

export function useParallax<T extends HTMLElement = HTMLDivElement>(speed = 0.3) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    let raf = 0;
    const fn = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { el.style.transform = `translateY(${window.pageYOffset * speed}px)`; }); };
    window.addEventListener('scroll', fn, { passive: true });
    return () => { window.removeEventListener('scroll', fn); cancelAnimationFrame(raf); };
  }, [speed]);
  return ref;
}
