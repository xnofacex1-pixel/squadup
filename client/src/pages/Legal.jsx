import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, HeartHandshake, LifeBuoy, Lock, ScrollText, ShieldCheck } from 'lucide-react';

const UPDATED = 'Last updated: 1 December 2026';

const CONTENT = {
  terms: {
    icon: ScrollText,
    title: 'Terms of Service',
    intro:
      'These terms explain the agreement between you and SquadUp when you create an account and use the platform. They are written in plain language on purpose.',
    sections: [
      {
        heading: 'Your account',
        body: [
          'You must provide a valid email address and keep your password private. You are responsible for activity that happens through your account.',
          'You must be at least 13 years old, or older where local law requires it, to use SquadUp.',
          'One person should have one account. Do not create accounts to avoid a suspension or ban.',
        ],
      },
      {
        heading: 'Acceptable use',
        body: [
          'Do not harass, threaten, dox, impersonate or defraud other players. Do not post content that is illegal, sexually exploitative, or that incites violence.',
          'Do not attempt to break authentication, scrape private data, overload the service, or access accounts and conversations that are not yours.',
          'Do not use SquadUp to distribute malware or to advertise unrelated commercial services without permission.',
        ],
      },
      {
        heading: 'Your content',
        body: [
          'You keep ownership of the messages, images and profile details you post. You grant SquadUp the technical permission needed to store and display that content to the people you shared it with.',
          'You are responsible for making sure you have the right to upload anything you post.',
        ],
      },
      {
        heading: 'Moderation',
        body: [
          'SquadUp staff can remove content, suspend accounts or ban accounts that break these terms or the Community Guidelines. Reports are reviewed by humans.',
          'Squad owners and community owners can manage their own members and channels. Their decisions are separate from platform moderation.',
        ],
      },
      {
        heading: 'Availability and changes',
        body: [
          'SquadUp is provided as-is. Features may change, and maintenance may interrupt the service.',
          'We may update these terms. Material changes will be announced inside the app before they take effect.',
        ],
      },
      {
        heading: 'Ending the agreement',
        body: [
          'You can delete your account at any time from Settings. Deletion removes your profile and personal data; content you shared with others may remain visible to them.',
          'We may end access if an account repeatedly breaks these terms.',
        ],
      },
    ],
  },
  privacy: {
    icon: Lock,
    title: 'Privacy Policy',
    intro:
      'This policy lists exactly what SquadUp stores, why it is stored and how you control it. It describes the data this deployment actually handles.',
    sections: [
      {
        heading: 'What we store',
        body: [
          'Account data: email address, username, a securely hashed password (never the plain password), account role and account state.',
          'Profile data you choose to provide: display name, biography, avatar, region, platform, experience level, gaming usernames, social links and game library.',
          'Activity data: friendships, friend requests, blocks, squad and community memberships, messages, channel messages, notifications, reports and support tickets.',
          'Technical data: a session cookie that keeps you signed in, and the timestamp of your last activity used to show presence.',
        ],
      },
      {
        heading: 'What we do not do',
        body: [
          'We do not sell your personal data.',
          'We do not read private conversations for advertising. Private messages are only opened for a specific abuse report or a legal request.',
          'We do not store plain-text passwords or expose password hashes through the API.',
        ],
      },
      {
        heading: 'Cookies',
        body: [
          'SquadUp uses a single first-party session cookie, marked HttpOnly, to authenticate your requests. There are no advertising or third-party tracking cookies.',
        ],
      },
      {
        heading: 'Your controls',
        body: [
          'Settings lets you change your profile visibility, who can send friend requests, who can message you, and whether your online status is visible.',
          'You can block players so they cannot contact you or view your profile, and you can download your information or delete your account from Settings.',
        ],
      },
      {
        heading: 'Retention',
        body: [
          'Account data is kept until you delete your account. Moderation records are kept after deletion so that bans cannot be evaded.',
          'Support tickets are kept until the request is resolved and the record is no longer needed.',
        ],
      },
      {
        heading: 'Contact',
        body: [
          'Privacy questions and data requests can be sent through the Support page and are tracked as tickets so you can follow their status.',
        ],
      },
    ],
  },
  guidelines: {
    icon: HeartHandshake,
    title: 'Community Guidelines',
    intro:
      'SquadUp exists so players can find people worth playing with. These guidelines apply everywhere on the platform: profiles, messages, squads, communities and voice rooms.',
    sections: [
      {
        heading: 'Play fair, be decent',
        body: [
          'Trash talk between consenting teammates is part of gaming. Targeted harassment, hate speech, slurs and threats are not.',
          'Do not single out players for their identity, skill level, hardware or region.',
          'Respect a no. If someone does not want to play, does not want to be messaged, or leaves a squad, let it go.',
        ],
      },
      {
        heading: 'Keep it safe',
        body: [
          'Do not share another person’s private information: real name, address, workplace, school, phone number or private images.',
          'Do not sexualise minors in any way. This results in an immediate permanent ban and, where required, a report to the authorities.',
          'Do not share cheats, cracks, stolen accounts or key-logging tools.',
        ],
      },
      {
        heading: 'Squads and communities',
        body: [
          'Squad owners set the tone for their squad. Write your rules, apply them consistently, and use moderators you trust.',
          'Community owners and administrators are responsible for their channels and their moderators.',
          'Do not use community channels to run scams, gambling, or paid boosting services.',
        ],
      },
      {
        heading: 'Voice rooms',
        body: [
          'Voice rooms are live. Do not record other participants without their knowledge, and do not play loud audio into an open room on purpose.',
        ],
      },
      {
        heading: 'Reporting',
        body: [
          'Report content instead of retaliating. Reports include the category, your explanation and a reference to the content, and they are reviewed by staff.',
          'Abusing the report system with false reports is itself a violation.',
        ],
      },
    ],
  },
  safety: {
    icon: ShieldCheck,
    title: 'Safety Center',
    intro:
      'Practical steps you can take to stay safe while meeting new players, and what to do when something goes wrong.',
    sections: [
      {
        heading: 'Control who can reach you',
        body: [
          'In Settings → Privacy you can restrict friend requests to friends of friends, limit messages to friends, and hide your online status.',
          'Blocking is instant and mutual: a blocked player cannot message you, send requests, invite you or view your profile.',
        ],
      },
      {
        heading: 'Before you squad up',
        body: [
          'Check a player’s profile: account age, shared games, region and whether you have mutual friends.',
          'Keep voice chat in the app rather than moving to an unknown third-party server.',
        ],
      },
      {
        heading: 'Protect your account',
        body: [
          'Use a unique password. SquadUp hashes passwords and never asks for them outside the sign-in form.',
          'Staff will never ask for your password, session cookie or a password reset code.',
          'Change your password from Settings → Security if you think someone else has it.',
        ],
      },
      {
        heading: 'If something happens',
        body: [
          'Block the account, then report the profile, message, squad or community with as much detail as you can.',
          'For urgent safety issues contact local emergency services first, then open a support ticket so we can act on the account.',
          'Reports about a security problem in SquadUp itself are prioritised; use the security category in the support form.',
        ],
      },
    ],
  },
  about: {
    icon: BookOpen,
    title: 'About SquadUp',
    intro:
      'SquadUp is a gaming social platform for finding teammates you actually want to keep playing with. Find your people. Build your squad.',
    sections: [
      {
        heading: 'Why it exists',
        body: [
          'Most matchmaking throws strangers together for one round. SquadUp is built around the longer relationship: the group chat that survives the game, the squad that reforms next season, the community that knows your main.',
        ],
      },
      {
        heading: 'What you can do here',
        body: [
          'Build a gaming profile with your games, platforms, region and experience level.',
          'Discover players with real filters, then add friends, message them, and form squads with roles and announcements.',
          'Join or run communities with text and voice channels, roles and moderation.',
          'Jump into peer-to-peer voice rooms that connect browsers directly.',
        ],
      },
      {
        heading: 'How it is built',
        body: [
          'SquadUp runs on a Node.js API with a SQLite database, a React front end, and WebSocket signalling for real-time messages, presence and voice.',
          'Voice audio is carried directly between participants over WebRTC; the server only relays connection signalling and membership checks.',
        ],
      },
      {
        heading: 'Honest limitations',
        body: [
          'Game artwork is generated from the game name and accent colour; SquadUp does not use official publisher assets and is not partnered with or endorsed by any game publisher.',
          'No live player counts from game publishers are shown, because SquadUp has no access to them.',
        ],
      },
    ],
  },
};

export function LegalPage({ kind = 'terms' }) {
  const page = CONTENT[kind] || CONTENT.terms;
  const Icon = page.icon;

  return (
    <div className="page page-narrow">
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Icon size={14} /> SquadUp
          </div>
          <h1>{page.title}</h1>
          <p>{page.intro}</p>
          <div className="hint">{UPDATED}</div>
        </div>
      </div>

      <div className="card prose">
        {page.sections.map((section) => (
          <section key={section.heading} style={{ marginBottom: 22 }}>
            <h2>{section.heading}</h2>
            {section.body.map((paragraph) => (
              <p key={paragraph.slice(0, 40)}>{paragraph}</p>
            ))}
          </section>
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <h3>
            <LifeBuoy size={16} /> Need help?
          </h3>
        </div>
        <p className="muted">
          The Support page has answers to common questions and a contact form. Tickets you open are tracked so you can
          see their status.
        </p>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <Link className="btn btn-primary" to="/support">
            Open support
          </Link>
          <Link className="btn btn-outline" to="/guidelines">
            Community guidelines
          </Link>
          <Link className="btn btn-ghost" to="/privacy">
            Privacy policy
          </Link>
        </div>
      </div>

      <Link to="/dashboard" className="link-btn">
        <ArrowLeft size={14} /> Back to dashboard
      </Link>
    </div>
  );
}
