import { ArrowRight, User, Users } from '../lib/icons';
import { useReveal } from '../lib/hooks';

export interface YouthTeamMember {
  photo: string;
  name: string;
  role: string;
}

interface YouthLeadershipSectionProps {
  label: string;
  title: string;
  intro: string;
  leader: YouthTeamMember & { bio: string };
  members: YouthTeamMember[];
  onContact: () => void;
}

function Portrait({
  photo,
  name,
  large = false,
  stretch = false,
}: {
  photo: string;
  name: string;
  large?: boolean;
  stretch?: boolean;
}) {
  const shape = stretch
    ? 'aspect-[4/5] w-full lg:aspect-auto lg:h-full'
    : 'aspect-[4/5] w-full';
  if (!photo) {
    return (
      <div
        className={`flex items-center justify-center bg-bg-elevated text-evangile-600 ${shape}`}
        aria-hidden="true"
      >
        <User className={large ? 'h-12 w-12' : 'h-9 w-9'} />
      </div>
    );
  }
  return (
    <img
      src={photo}
      alt={name ? `Portrait de ${name}` : ''}
      loading="lazy"
      decoding="async"
      className={`object-cover transition-transform duration-500 group-hover:scale-[1.03] ${shape}`}
    />
  );
}

/**
 * Équipe dirigeante de la Génération Espoir : le berger puis son équipe.
 * Aucun nom n'est prérempli : les fiches s'affichent dès que le back-office
 * renseigne le portrait, le nom et la fonction.
 */
export function YouthLeadershipSection({
  label,
  title,
  intro,
  leader,
  members,
  onContact,
}: YouthLeadershipSectionProps) {
  const { ref, visible } = useReveal();
  const hasLeader = Boolean(leader.name || leader.photo);
  const hasMembers = members.length > 0;

  return (
    <section
      ref={ref}
      className={`reveal ${visible ? 'in' : ''} px-4 py-16 md:py-24`}
      aria-label="Équipe dirigeante de la Génération Espoir"
    >
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <p className="section-label">{label}</p>
          <h2 className="section-title mt-4">{title}</h2>
          <div className="rule-accent mt-6" />
          <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">{intro}</p>
        </div>

        {hasLeader ? (
          <div className="mt-10 grid gap-px border border-line bg-line lg:grid-cols-12">
            <article className="group flex h-full flex-col bg-bg-card lg:col-span-5">
              <div className="overflow-hidden lg:flex lg:flex-1 lg:min-h-[420px]">
                <Portrait photo={leader.photo} name={leader.name} large stretch />
              </div>
              <div className="p-6 md:p-8">
                <p className="section-eyebrow">{leader.role || 'Berger'}</p>
                <h3 className="mt-2 font-serif text-2xl font-semibold text-cream">
                  {leader.name}
                </h3>
                {leader.bio ? (
                  <p className="mt-3 text-sm leading-relaxed text-muted">{leader.bio}</p>
                ) : null}
              </div>
            </article>

            <div className="grid grid-cols-2 gap-px bg-line lg:col-span-7">
              {hasMembers ? (
                members.map((member, i) => (
                  <article
                    key={`${member.name}-${i}`}
                    className={`group bg-bg-card reveal-delay-${(i % 3) + 1}`}
                  >
                    <div className="overflow-hidden">
                      <Portrait photo={member.photo} name={member.name} />
                    </div>
                    <div className="p-4 sm:p-5 md:p-6">
                      <h3 className="font-serif text-lg font-semibold text-cream">{member.name}</h3>
                      {member.role ? (
                        <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-evangile-600">
                          {member.role}
                        </p>
                      ) : null}
                    </div>
                  </article>
                ))
              ) : (
                <div className="flex flex-col justify-center bg-bg-card p-6 col-span-2 md:p-8">
                  <span className="inline-flex h-11 w-11 items-center justify-center border border-line text-evangile-600">
                    <Users className="h-5 w-5" />
                  </span>
                  <p className="mt-5 text-sm leading-relaxed text-muted">
                    L'équipe qui accompagne le berger de la Génération Espoir sera présentée ici :
                    responsables de la louange, de la prière, de la communion et de l'accueil.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-10 border border-line bg-bg-card p-6 md:p-10">
            <span className="inline-flex h-12 w-12 items-center justify-center border border-line text-evangile-600">
              <Users className="h-5 w-5" />
            </span>
            <p className="mt-6 max-w-2xl text-sm leading-relaxed text-muted">
              Le berger de la Génération Espoir et son équipe seront présentés ici avec leurs
              portraits et leurs fonctions. En attendant leur publication, le bureau pastoral
              reste joignable pour toute question.
            </p>
            <button onClick={onContact} className="btn-primary mt-6">
              Nous écrire <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
