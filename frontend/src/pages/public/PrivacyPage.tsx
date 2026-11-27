import { Card } from '@/components/ui/Card';
import { Page, PageHeader } from '@/components/ui/Layout';

const sections: { title: string; body: React.ReactNode }[] = [
  {
    title: 'What we collect',
    body: (
      <ul>
        <li>
          <strong>Account details</strong> – your name, email address, optional organization and an encrypted (hashed) password.
        </li>
        <li>
          <strong>Contributions</strong> – tree records, measurements, photos, incident reports, event registrations and adoptions,
          including the locations you record.
        </li>
        <li>
          <strong>Security information</strong> – the IP address and browser of active sessions and an audit log of changes, used to
          protect accounts and data integrity.
        </li>
      </ul>
    ),
  },
  {
    title: 'How we use it',
    body: (
      <ul>
        <li>To run ArborGIS: mapping, identification review, monitoring, conservation planning and reports.</li>
        <li>To credit you: your name is shown next to your contributions. Your email address is never shown publicly.</li>
        <li>Event organizers see the names and emails of people who registered for their events, to coordinate attendance.</li>
        <li>Incident reports can be submitted with your identity hidden; only administrators can then see who reported.</li>
      </ul>
    ),
  },
  {
    title: 'Protecting people and species',
    body: (
      <ul>
        <li>Location metadata (EXIF/GPS) is removed from every uploaded photo.</li>
        <li>Exact locations of sensitive, threatened species are hidden from the public and shown only as a ~5 km grid cell.</li>
        <li>Passwords are stored as salted scrypt hashes; sessions use secure, HTTP-only cookies.</li>
      </ul>
    ),
  },
  {
    title: 'Your rights (Republic Act No. 10173)',
    body: (
      <ul>
        <li>
          <strong>Access & portability</strong> – view your records in the registry and export them (CSV, GeoJSON, KML).
        </li>
        <li>
          <strong>Correction</strong> – update your profile anytime under My account.
        </li>
        <li>
          <strong>Erasure</strong> – delete your account under My account → Privacy. Your personal details are removed; scientific
          records you contributed remain without your name.
        </li>
        <li>For any other request or concern, contact the administrator of this ArborGIS installation.</li>
      </ul>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <Page>
      <PageHeader
        title="Privacy notice"
        description="How ArborGIS handles personal information, in line with the Data Privacy Act of 2012 (RA 10173)."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {sections.map((s) => (
          <Card key={s.title} title={s.title}>
            <div className="prose-arbor text-[14.5px]">{s.body}</div>
          </Card>
        ))}
      </div>
    </Page>
  );
}
