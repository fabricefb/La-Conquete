import { useMemo } from 'react';

interface FacebookPagePluginProps {
  href: string;
  width?: number;
  height?: number;
  tabs?: 'timeline' | 'events' | 'messages';
  title?: string;
}

/**
 * Plugin Page officiel de Facebook : iframe public, sans jeton ni approbation.
 * La largeur s'adapte au conteneur, la hauteur reste fixe (le fil défile
 * à l'intérieur du cadre rendu par Facebook).
 */
export function FacebookPagePlugin({
  href,
  width = 500,
  height = 720,
  tabs = 'timeline',
  title = 'Fil Facebook de la page officielle',
}: FacebookPagePluginProps) {
  const src = useMemo(() => {
    const params = new URLSearchParams({
      href,
      tabs,
      width: String(width),
      height: String(height),
      small_header: 'false',
      adapt_container_width: 'true',
      hide_cover: 'false',
      show_facepile: 'false',
      lazy: 'true',
    });
    return `https://www.facebook.com/plugins/page.php?${params.toString()}`;
  }, [href, tabs, width, height]);

  return (
    <iframe
      src={src}
      title={title}
      width={width}
      height={height}
      loading="lazy"
      scrolling="no"
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
      allowFullScreen
      className="block w-full border-0"
      style={{ height }}
    />
  );
}
