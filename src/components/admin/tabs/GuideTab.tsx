import {
  Eye, EyeOff, GripVertical, Palette,
  Image as ImageIcon, MapPin, ChevronDown, ChevronRight,
  BookOpen, Info, Lightbulb, AlertTriangle, Newspaper,
  LayoutDashboard, FileText, Headphones, Zap, Radio, Shield,
} from 'lucide-react';
import { useState } from 'react';

/* ═══════════════════════════════════════════════════════════════════
   Guide du back-office — documentation vivante du panneau d'administration.
   À mettre à jour à chaque évolution de l'interface.
   ═══════════════════════════════════════════════════════════════════ */

function AccordionItem({
  title,
  icon: Icon,
  children,
  defaultOpen = false,
  accent = 'text-amber-400',
}: {
  title: string;
  icon: typeof Info;
  children: React.ReactNode;
  defaultOpen?: boolean;
  accent?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/5"
      >
        <Icon className={`h-5 w-5 shrink-0 ${accent}`} />
        <span className="flex-1 text-sm font-semibold text-white">{title}</span>
        {open ? <ChevronDown className="h-4 w-4 text-white/40" /> : <ChevronRight className="h-4 w-4 text-white/40" />}
      </button>
      {open && (
        <div className="border-t border-white/5 px-5 py-4 text-sm text-white/70 leading-relaxed space-y-3">
          {children}
        </div>
      )}
    </div>
  );
}

function Step({ num, children }: { num: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-xs font-bold text-amber-400">
        {num}
      </div>
      <div className="flex-1">{children}</div>
    </div>
  );
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="mt-2 rounded-lg bg-black/40 border border-white/5 p-3 text-xs text-amber-300/80 font-mono overflow-x-auto">
      {children}
    </pre>
  );
}

function TipBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-lg bg-amber-500/5 border border-amber-500/15 p-3">
      <Lightbulb className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
      <div className="text-xs text-amber-200/80">{children}</div>
    </div>
  );
}

function WarningBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-lg bg-red-500/5 border border-red-500/15 p-3">
      <AlertTriangle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
      <div className="text-xs text-red-200/80">{children}</div>
    </div>
  );
}

const HOMEPAGE_SECTIONS: Array<[string, string]> = [
  ['Barre supérieure', 'Communiqués défilants, horloge, indicateur en direct'],
  ['Héro plein écran', 'Photo de fond, titre, sous-titre et boutons d’appel à action'],
  ['Événements — À la une', 'Prochaines dates publiées au calendrier'],
  ['Trois Piliers', 'Foi, Communauté, Mission'],
  ['Mot du pasteur', 'Bande éditoriale : portrait sans cadre, mot fantôme, liste à filets et CTA'],
  ['Bureau pastoral', 'Cartes des pasteurs et de leurs fonctions'],
  ['Messages récents', 'Dernières prédications de l’église et de YouTube'],
  ['Prochain pas', 'Parcours proposé aux nouveaux venus'],
  ['Premier dimanche', 'Accueil des premières visites'],
  ['Explorer', 'Quatre cartes vers les pages du site'],
  ['Actualités', 'Derniers articles publiés'],
  ['Verset du jour', 'Carte du verset, partage et export image'],
  ['Témoignages', 'Carrousel des témoignages validés'],
  ['Prière & témoignage', 'Formulaire de prière et de témoignage'],
  ['Carte & appel à action', 'Localisation et invitation finale'],
];

export function GuideTab() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-12">
      {/* En-tête */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/20">
            <BookOpen className="h-5 w-5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">Guide du back-office</h1>
            <p className="text-xs text-white/40">
              Comprendre le menu, publier sans erreur et garder le site cohérent
            </p>
          </div>
        </div>
      </div>

      {/* 1 — Organisation du menu */}
      <AccordionItem title="Comprendre le menu d’administration" icon={Info} defaultOpen accent="text-blue-400">
        <p>
          Le menu est organisé par usage. Chaque entrée ouvre un onglet de travail ; les modifications
          ne partent sur le site public qu’après un clic sur <strong className="text-white">Enregistrer</strong>.
        </p>
        <div className="mt-3 space-y-2 text-xs">
          {[
            ['Monitoring', 'Tableau de bord, utilisateurs, alertes et visites'],
            ['Pages', 'Accueil — sections, Guide'],
            ['Contenu', 'Autres pages, Photos & vidéos, Articles, Cartes Explorer, Prédications, Audio, Thème, Animations, Témoignages, Messages, Annonces, Communiqués, Émissions, Verset du jour'],
            ['Organisation', 'Départements, Ministères, Affectations, Créneaux, Événements, Lieux & extensions, Média & Communication'],
            ['Pastorale', 'Équipe Pastorale, Pipeline Âmes, Onboarding, Protocole, Évangélisation'],
            ['Système', 'Paramètres, Live / Direct'],
          ].map(([group, tabs]) => (
            <div key={group} className="rounded-lg border border-white/5 bg-white/[0.03] p-2.5">
              <p className="font-semibold text-white/85">{group}</p>
              <p className="mt-0.5 text-white/50">{tabs}</p>
            </div>
          ))}
        </div>
        <TipBox>
          Le pasteur et les responsables de service voient un menu réduit : les groupes
          <strong> Pages</strong> et <strong>Contenu</strong> restent réservés à l’administration.
        </TipBox>
      </AccordionItem>

      {/* 2 — Accueil */}
      <AccordionItem title="Accueil — visibilité, ordre et paramètres" icon={LayoutDashboard} defaultOpen accent="text-emerald-400">
        <p>
          L’onglet <strong className="text-white">Pages → Accueil — sections</strong> pilote la page
          d’accueil publique, bloc par bloc. Voici les sections actuelles :
        </p>
        <div className="mt-3 space-y-1.5 text-xs">
          {HOMEPAGE_SECTIONS.map(([label, desc]) => (
            <div key={label} className="flex gap-2">
              <span className="w-44 shrink-0 font-mono text-white/50">{label}</span>
              <span className="text-white/50">{desc}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-2">
          <Step num={1}>
            <p className="text-white/80">
              Cliquez sur une section dans le panneau de gauche pour régler sa visibilité
              (<Eye className="inline h-3.5 w-3.5 text-white/60" /> / <EyeOff className="inline h-3.5 w-3.5 text-red-400/70" />),
              son ordre et ses paramètres.
            </p>
          </Step>
          <Step num={2}>
            <p className="text-white/80">
              Faites glisser <GripVertical className="inline h-4 w-4 text-white/40" /> la poignée pour changer
              l’ordre d’affichage.
            </p>
          </Step>
          <Step num={3}>
            <p className="text-white/80">
              Cliquez sur <strong className="text-amber-400">Enregistrer</strong> en haut à droite.
            </p>
          </Step>
        </div>
        <WarningBox>
          Le héro et le pied de page font partie de la structure fixe : ils ne peuvent pas être masqués.
          Rien n’est sauvegardé automatiquement.
        </WarningBox>
      </AccordionItem>

      {/* 3 — Mot du pasteur */}
      <AccordionItem title="Mot du pasteur : bande éditoriale et portrait" icon={ImageIcon} accent="text-pink-400">
        <p>
          La section se présente comme une bande éditoriale sur deux colonnes : le portrait à gauche,
          posé nu sur une lueur de marque, puis la lettre pastorale à droite. Tout se règle
          dans <strong className="text-white">Pages → Accueil — sections → Mot du pasteur</strong>.
        </p>
        <ul className="mt-2 list-disc pl-4 space-y-1 text-xs text-white/60">
          <li><strong>Portrait sans cadre</strong> : déposez un PNG ou WebP à fond transparent ; les marges vides sont rognées et le pasteur se détache sur un halo discret, sans bordure ni bloc. Un JPG/WebP opaque est fondu vers le bas, avec zoom et décalage réglables.</li>
          <li><strong>Nom</strong> : le champ accepte une police manuscrite (Great Vibes, Allura, Parisienne…). Un aperçu du nom s’affiche sous le champ.</li>
          <li><strong>Signature et ligne d’église</strong> : image facultative, ou simple ligne sous la fonction du pasteur.</li>
          <li><strong>Mot fantôme vertical</strong> : grand mot en filigrane le long du texte (ex. « Pasteur »), affiché à partir de 1024 px et masqué sur mobile.</li>
          <li><strong>Image de fond</strong> : photo très discrète (6 % d’opacité) derrière les deux colonnes. <strong>Motif de fond</strong> : tuile PNG répétée ; sans tuile, un pointillé graphique est utilisé.</li>
          <li><strong>Points forts 1 à 4</strong> : liste à tirets rouges entre les paragraphes et la citation. Tant que les quatre champs sont vides, la liste n’apparaît pas.</li>
          <li><strong>Alignement</strong> : gauche (éditorial), centre ou droite ; la citation et le bouton suivent le même alignement. Le bouton ouvre la page À propos.</li>
        </ul>
        <TipBox>
          Pour un rendu net, utilisez un PNG d’au moins 800 px de large et vérifiez que les épaules ne sont
          pas coupées. La lueur, les filets et le survol du bouton reprennent automatiquement les couleurs
          du thème.
        </TipBox>
      </AccordionItem>

      {/* 4 — Verset du jour */}
      <AccordionItem title="Verset du jour : carte, programmation et citation" icon={BookOpen} accent="text-yellow-400">
        <p>
          L’onglet <strong className="text-white">Contenu → Verset du jour</strong> règle la carte affichée
          sur l’accueil, sur la page <span className="font-mono text-white/60">#verset</span> et dans l’espace membre.
        </p>

        <div className="mt-3 space-y-3 text-xs text-white/60">
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Apparence</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Logo centré, grands guillemets, texte avec noms divins en gras, référence soulignée</li>
              <li>Image de fond, voile de couleur et opacité</li>
              <li>Ornement PNG transparent posé sous le texte (facultatif)</li>
              <li>Bandeau bas : libellé et couleur réglables</li>
              <li>Police du verset et couleur d’accent</li>
            </ul>
          </div>

          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Programmation</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li><strong>Verset aléatoire</strong> : un passage différent chaque jour, de façon déterministe.</li>
              <li><strong>Passages programmés</strong> : choisissez un livre, un chapitre et une plage de versets (<span className="font-mono">Jean 1:1-10</span>).</li>
              <li><strong>Commentaire court</strong> : une phrase ou une citation, reprise sous le verset et dans le partage.</li>
              <li><strong>Citation programmée</strong> : remplace le verset entre deux dates (ex. du 1er au 3). À la fin de la période, le verset aléatoire reprend automatiquement.</li>
            </ul>
          </div>

          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Partage</p>
            <p>
              Le bouton Partager propose WhatsApp, Facebook et l’image de la carte. L’export utilise
              exactement les réglages ci-dessus, y compris l’ornement et le bandeau.
            </p>
          </div>
        </div>
        <WarningBox>
          N’utilisez que des versets de la Bible Louis Segond embarquée et des citations dont
          l’auteur est connu. Une citation sans référence s’affiche sans mention ; mieux vaut ne rien inventer.
        </WarningBox>
      </AccordionItem>

      {/* 5 — Thème */}
      <AccordionItem title="Thème : couleurs, arrondis et polices" icon={Palette} accent="text-purple-400">
        <p>
          L’onglet <strong className="text-white">Contenu → Thème</strong> change l’apparence générale du site public.
        </p>
        <div className="mt-3 space-y-2 text-xs text-white/60">
          <p>
            <strong className="text-white">Modèles de couleurs</strong> — un clic applique trois rôles :
          </p>
          <ul className="list-disc pl-4 space-y-0.5">
            <li><strong>Principale</strong> : filets, libellés de section, boutons et accents</li>
            <li><strong>Secondaire</strong> : fonds marine du mode sombre et surfaces associées</li>
            <li><strong>Accent</strong> : teintes douces (bordures, surfaces claires)</li>
          </ul>
          <p>
            Les sélecteurs permettent aussi d’ajuster chaque couleur à la main, puis les arrondis,
            le style de bouton, le style de carte, la police des titres et celle du corps.
          </p>
        </div>
        <TipBox>
          L’aperçu est immédiat dans l’administration. Le site public reprend les couleurs au chargement
          suivant. En mode clair, le fond reste clair : seules les couleurs d’accent et de bouton changent.
        </TipBox>
      </AccordionItem>

      {/* 6 — Animations */}
      <AccordionItem title="Animations : ce que chaque réglage contrôle réellement" icon={Zap} accent="text-orange-400">
        <p>
          L’onglet <strong className="text-white">Contenu → Animations</strong> s’applique au site public.
        </p>
        <ul className="mt-2 list-disc pl-4 space-y-1 text-xs text-white/60">
          <li><strong>Révélation au défilement</strong> : durée et courbe du fondu des blocs qui arrivent à l’écran.</li>
          <li><strong>Effets au survol</strong> : durée et courbe des zooms et élévations sur les cartes, vignettes et le menu.</li>
          <li><strong>Transition entre pages</strong> : fondu à l’ouverture d’une nouvelle page.</li>
          <li><strong>Défilement du bandeau</strong> : vitesse du bandeau de communiqués.</li>
          <li><strong>Interrupteurs</strong> : coupent la révélation ou les effets de survol sans toucher au reste.</li>
        </ul>
        <p className="text-xs text-white/50">
          Le bouton « Tester » montre un exemple avec les valeurs en cours. Les personnes qui ont demandé
          à leur système de réduire les animations gardent un site statique, quels que soient ces réglages.
        </p>
        <WarningBox>
          Restez sobre : une révélation au-delà de 1 s et une transition de page au-delà de 0,8 s donnent
          une impression de lenteur sur téléphone.
        </WarningBox>
      </AccordionItem>

      {/* 7 — Autres pages */}
      <AccordionItem title="Contenu → Autres pages : textes et images des pages publiques" icon={FileText} accent="text-sky-400">
        <p>
          Cet onglet couvre toutes les pages sauf l’accueil. L’interface se lit en trois colonnes :
          <strong className="text-white"> Page</strong> → <strong className="text-white">Section</strong> → <strong className="text-white">Champs</strong>.
          Sur un écran étroit, deux menus déroulants remplacent les deux premières colonnes.
        </p>
        <div className="mt-3">
          <Step num={1}><p className="text-white/80">Choisissez la page dans le premier panneau. Le compteur indique le nombre de champs déjà enregistrés.</p></Step>
          <Step num={2}><p className="text-white/80">Choisissez la section dans le deuxième panneau. Les sections documentées restent visibles même vides, pour compléter une page sans passer par la base.</p></Step>
          <Step num={3}><p className="text-white/80">Modifiez les champs à droite, puis cliquez sur <strong className="text-amber-400">Enregistrer</strong> (en haut ou en bas).</p></Step>
        </div>
        <ul className="mt-3 list-disc pl-4 space-y-0.5 text-xs text-white/60">
          <li>Les champs modifiés sont surlignés en jaune, et un rappel « Modifications non enregistrées » apparaît en haut.</li>
          <li>Un champ <strong>police</strong> affiche un aperçu du nom et propose les polices manuscrites.</li>
          <li>Un champ <strong>image</strong> accepte un envoi depuis l’ordinateur ou une URL.</li>
          <li>Les clés terminant par <code className="font-mono text-amber-300/80">_align</code>, <code className="font-mono text-amber-300/80">_pos_x</code>, <code className="font-mono text-amber-300/80">_pos_y</code> ou <code className="font-mono text-amber-300/80">_scale</code> reçoivent un contrôle adapté : boutons Gauche/Centre/Droite, Haut/Centre/Bas ou curseur de zoom.</li>
          <li>Un champ d’activation (<code className="font-mono text-amber-300/80">_active</code>) s’affiche comme un interrupteur « Affiché sur le site / Masqué ».</li>
        </ul>
        <WarningBox>
          Changer de page alors que des modifications ne sont pas enregistrées ouvre une confirmation :
          vous pouvez enregistrer puis changer, changer sans enregistrer ou annuler. Quitter le site
          avec des modifications en attente déclenche aussi un avertissement du navigateur.
        </WarningBox>
        <TipBox>
          Le panneau de droite n’affiche que les champs de la section sélectionnée. Si un texte
          n’apparaît pas, revenez au panneau du milieu et vérifiez la section choisie.
        </TipBox>
      </AccordionItem>

      {/* 8 — Prédications & audio */}
      <AccordionItem title="Prédications et audio : diffuser, puis lire sur place" icon={Radio} accent="text-red-400">
        <p>
          La page publique <span className="font-mono text-white/60">#predications</span> réunit les
          prédications de l’église et les vidéos de la chaîne YouTube. Aujourd’hui, les vidéos se regardent
          sur YouTube ou Facebook.
        </p>
        <div className="mt-3 space-y-3 text-xs text-white/60">
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Onglet Prédications</p>
            <p>
              Ajoutez une prédication avec son titre, l’orateur, la date, la série, le lien vidéo et,
              si vous l’avez, le lien du fichier audio.
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Section « À écouter »</p>
            <p>
              Dès qu’une prédication possède un lien audio, la section apparaît sur la page publique avec
              un lecteur interne : lecture, pause, déplacement dans la piste et durée. Aucun lecteur vide
              n’est affiché tant qu’aucun audio n’est déposé.
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-white">Onglet Audio</p>
            <p>
              Il gère les pistes de la médiathèque (prédications, louange, enseignements) lues dans le
              lecteur flottant du site. C’est un outil distinct de la section « À écouter ».
            </p>
          </div>
        </div>
        <WarningBox>
          N’ajoutez un lien audio que s’il est public et stable (fichier hébergé par l’église ou lien
          définitif). Un lien temporaire ou privé produira un lecteur qui ne démarre pas.
        </WarningBox>
      </AccordionItem>

      {/* 9 — Autres contenus */}
      <AccordionItem title="Articles, témoignages, annonces et communiqués" icon={Newspaper} accent="text-teal-400">
        <ul className="list-disc pl-4 space-y-1 text-xs text-white/60">
          <li><strong>Articles & actualités</strong> : titre, catégorie, date, résumé, photo et corps. Cochez « Publié » et, si besoin, « À la une ».</li>
          <li><strong>Témoignages</strong> : chaque témoignage envoyé depuis le site ou le dashboard membre arrive « En attente ». Validez (bouton vert) pour le publier sur la page d'accueil et le mur des témoignages, ou rejetez-le. Le badge « Membre » distingue les envois des fidèles.</li>
          <li><strong>Requêtes de prière</strong> : toutes les demandes (formulaire d'accueil, onboarding, dashboard) arrivent « À modérer ». « Publier sur le mur » les rend visibles à tous, « Exaucée » les archive, « Retirer du mur » les masque sans les supprimer. Les confidentielles restent réservées à l'équipe.</li>
          <li><strong>Annonces</strong> : messages courts destinés aux membres.</li>
          <li><strong>Communiqués</strong> : documents du secrétariat, rattachés à une date.</li>
          <li><strong>Émissions</strong> : rendez-vous récurrents et liens de diffusion.</li>
          <li><strong>Messages</strong> : demandes reçues via les formulaires du site.</li>
        </ul>
        <TipBox>
          Le contenu publié est visible immédiatement après enregistrement. Relisez les noms propres et
          les dates avant de publier.
        </TipBox>
      </AccordionItem>

      {/* 10 — Organisation */}
      <AccordionItem title="Organisation : départements, créneaux et événements" icon={MapPin} accent="text-green-400">
        <p>
          Le groupe <strong className="text-white">Organisation</strong> décrit la vie de l’église :
          départements, ministères, affectations, créneaux, événements, lieux et extensions.
        </p>
        <ul className="mt-2 list-disc pl-4 space-y-1 text-xs text-white/60">
          <li><strong>Départements</strong> : équipes et responsables ; l’inscription des membres est validée par l’administration.</li>
          <li><strong>Créneaux</strong> : services et plages horaires, avec les formulaires associés.</li>
          <li><strong>Événements</strong> : dates, lieux et inscriptions ; les événements à venir alimentent l’accueil.</li>
          <li><strong>Lieux & extensions</strong> : siège et extensions missionnaires, avec adresse, pasteur et horaires.</li>
        </ul>
        <WarningBox>
          Ne créez une extension ou un événement que lorsque le nom, l’adresse, la date et le responsable
          sont confirmés. Les informations inventées sont interdites.
        </WarningBox>
      </AccordionItem>

      {/* 11 — Espaces et accès */}
      <AccordionItem title="Espaces pastoral et de service" icon={Shield} accent="text-indigo-400">
        <p>
          L’espace pastoral et les espaces de service sont séparés du back-office :
          le pasteur voit la vie de l’église (départements, créneaux, événements, communiqués,
          messages, témoignages, verset du jour), sans accès aux pages publiques ni au thème.
        </p>
        <ul className="mt-2 list-disc pl-4 space-y-1 text-xs text-white/60">
          <li>Seule l’administration crée les comptes et valide les chefs de département.</li>
          <li>Un membre voit son espace personnel : verset, événements, RSVP et mur de témoignages.</li>
          <li>Les inscriptions aux départements restent limitées aux départements ouverts.</li>
        </ul>
      </AccordionItem>

      {/* 12 — Paramètres et sauvegarde */}
      <AccordionItem title="Paramètres, mode local et sauvegarde" icon={Info} accent="text-slate-400">
        <p>
          L’onglet <strong className="text-white">Système → Paramètres</strong> regroupe les réglages
          globaux : nom du site, contact, réseaux sociaux et référencement.
        </p>
        <ul className="mt-2 list-disc pl-4 space-y-1 text-xs text-white/60">
          <li>Les coordonnées alimentent le pied de page, la page Contact et la carte.</li>
          <li>En mode local, tout est enregistré dans <span className="font-mono">.local-admin/</span> sur cet ordinateur, sans envoi sur Internet.</li>
          <li>Le bouton <strong>Exporter</strong> télécharge une copie de secours de l’état local.</li>
        </ul>
        <CodeBlock>{`Sauvegarde recommandée :
1. Exporter l'état local
2. Conserver une copie sur le Drive de l'église
3. Ne jamais publier le dossier .local-admin/`}</CodeBlock>
        <WarningBox>
          En production, les contenus sont stockés dans Supabase. Le mode local sert au développement et
          aux démonstrations : ne le confondez pas avec les données du site en ligne.
        </WarningBox>
      </AccordionItem>

      {/* 13 — Bonnes pratiques */}
      <AccordionItem title="Bonnes pratiques éditoriales" icon={Lightbulb} accent="text-amber-400">
        <ul className="list-disc pl-4 space-y-1 text-xs text-white/60">
          <li>N’écrivez que des informations vérifiées : pasteurs, photos, chiffres, adresses et horaires réels.</li>
          <li>Enregistrez après chaque série de modifications et vérifiez la page publique.</li>
          <li>Préférez des photos nettes, cadrées et légères (moins de 400 Ko) pour les connexions lentes.</li>
          <li>Un titre court et une phrase d’introduction valent mieux qu’un long paragraphe sur mobile.</li>
          <li>Relisez les noms propres, les accents et les références bibliques avant publication.</li>
        </ul>
        <TipBox>
          En cas de doute sur un réglage, utilisez « Réinitialiser » dans l’onglet concerné, puis
          réappliquez seulement les changements utiles.
        </TipBox>
      </AccordionItem>
    </div>
  );
}
