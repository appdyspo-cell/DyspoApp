import { format } from 'date-fns';
import { Subject } from 'rxjs';
import { CreateEventPage } from './create-event.page';

describe('CreateEventPage', () => {
  let page: any;

  beforeEach(() => {
    page = Object.assign(Object.create(CreateEventPage.prototype), {
      agendaEvent: { startISO: '2026-12-08T10:00:00', endISO: '2026-12-08T11:00:00', ref_end_ISO: '2026-12-08T23:59:59' },
      autocompletePlaceInput: { input: '' },
      membersInfoSubject: new Subject<void>(),
      searchSubject: new Subject<string>(),
      zone: { run: (fn: () => void) => fn() },
      utils: { formatDate: () => '', formatTime: () => '', formatISODate: () => '' },
    });
  });

  describe('début proposé', () => {
    const start = (day: Date, now: Date) => format(page.defaultStart(day.getTime(), now), 'yyyy-MM-dd HH:mm');

    it('dans une heure en journée', () => {
      const now = new Date(2026, 11, 8, 10, 30);
      expect(start(now, now)).toBe('2026-12-08 11:30');
    });
    it('le lendemain après 23 h', () => {
      const now = new Date(2026, 11, 8, 23, 30);
      expect(start(now, now)).toBe('2026-12-09 00:30');
    });
    it('reste sur le jour choisi dans le calendrier', () => {
      expect(start(new Date(2026, 11, 20), new Date(2026, 11, 8, 23, 30))).toBe('2026-12-20 00:00');
    });
  });

  it('déplace aussi le jour de fin quand seule la date de début change', () => {
    page.onStartDateOnlyChanged({ detail: { value: '2026-12-11T00:00:00' } });
    const day = (iso: string) => iso.substring(0, 10);
    expect([day(page.agendaEvent.ref_start_ISO), day(page.agendaEvent.ref_end_ISO), day(page.agendaEvent.endISO)])
      .toEqual(['2026-12-11', '2026-12-11', '2026-12-11']);
  });

  describe('lieu', () => {
    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it("garde l'adresse tapée et arrête d'attendre Google après 5 s", () => {
      page.autocompletePlaceInput.input = ' 12 rue des Lilas ';
      page.updateSearchResults();
      expect(page.isSearching).toBeTrue();
      jasmine.clock().tick(5000);
      expect(page.isSearching).toBeFalse();
      expect(page.noPlaceFound).toBeTrue();
      expect(page.agendaEvent.place_description).toBe('12 rue des Lilas');
    });

    it("efface l'adresse enregistrée avec le champ", () => {
      page.agendaEvent.place_description = 'Ancienne adresse';
      page.clearAutocomplete();
      expect(page.agendaEvent.place_description).toBe('');
    });
  });
});
