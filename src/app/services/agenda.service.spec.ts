import { AgendaService } from './agenda.service';

/** Instance sans constructeur : on teste la logique, pas Firebase. */
function createService(props: object = {}): AgendaService {
  return Object.assign(Object.create(AgendaService.prototype), props);
}

describe('AgendaService', () => {
  describe('planning de garde', () => {
    const week1 = [true, true, false, false, false, false, false];
    const week2 = [false, false, false, false, false, true, true];
    const schedule = [...week1, ...week2];
    const monday = new Date(2026, 11, 7).getTime(); // lundi 7 décembre 2026

    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('garde le même ordre la semaine de référence', () => {
      jasmine.clock().mockDate(new Date(2026, 11, 13, 23)); // dimanche soir
      expect(createService().custodyPatternForCurrentWeek(schedule, monday)).toEqual(schedule);
    });

    it('inverse les deux semaines la semaine suivante', () => {
      jasmine.clock().mockDate(new Date(2026, 11, 14, 8));
      expect(createService().custodyPatternForCurrentWeek(schedule, monday)).toEqual([...week2, ...week1]);
    });

    it("reste juste après le changement d'heure", () => {
      jasmine.clock().mockDate(new Date(2027, 2, 29, 8)); // 16 semaines plus tard
      expect(createService().custodyPatternForCurrentWeek(schedule, monday)).toEqual(schedule);
    });
  });

  describe('série récurrente', () => {
    const ev = (uid: string, ts: number, parent?: string, admin = 'moi') =>
      ({ uid, start_date_ts: ts, parent_agenda_event_uid: parent, admin_uid: admin }) as any;
    const service = createService({
      uid: 'moi',
      agendaEvents: [ev('r2', 3, 'a'), ev('a', 1), ev('r1', 2, 'a'), ev('seul', 2), ev('x', 4, 'a', 'autre')],
    });
    const uids = (event: any) => service.getEventSeries(event).map((e) => e.uid);

    it('retrouve toutes les dates depuis la première', () => expect(uids(ev('a', 1))).toEqual(['a', 'r1', 'r2']));
    it('retrouve toutes les dates depuis une répétition', () =>
      expect(uids(ev('r1', 2, 'a'))).toEqual(['a', 'r1', 'r2']));
    it('ne renvoie que lui-même pour un événement simple', () => expect(uids(ev('seul', 2))).toEqual(['seul']));
  });
});
