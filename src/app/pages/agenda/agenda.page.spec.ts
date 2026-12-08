import { AgendaPage } from './agenda.page';

describe('AgendaPage — pastilles du calendrier', () => {
  const datesOf = (event: object) => {
    const page: AgendaPage = Object.assign(Object.create(AgendaPage.prototype), {
      agendaEvents: [{ members_uid: ['moi'], ...event }],
    });
    page.buildCalendarEventDates();
    return [...page.calendarEventDates];
  };

  it('marque chaque jour d’un événement long', () => {
    expect(
      datesOf({ ref_start_ISO: '2026-12-30T00:00:00', ref_end_ISO: '2027-01-01T23:59:59', endISO: '2027-01-01T12:00:00' })
    ).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  });

  it('affiche les anciens événements dont la fin est restée avant le début', () => {
    expect(
      datesOf({ ref_start_ISO: '2026-12-11T00:00:00', ref_end_ISO: '2026-12-08T23:59:59', endISO: '2026-12-11T11:57:00' })
    ).toEqual(['2026-12-11']);
  });
});
