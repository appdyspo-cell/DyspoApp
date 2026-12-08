import { DateChatFormatPipe } from './date-chat-format.pipe';

describe('DateChatFormatPipe', () => {
  it("affiche l'heure puis la date en français", () => {
    expect(new DateChatFormatPipe().transform('2026-12-08T09:05:00')).toBe('09:05 08 déc.');
  });
});
