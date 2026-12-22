import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { EntriesService, TimeEntry, TimeEntryInput, WORK_TYPES, WorkType } from './entries.service';

interface DayGroup {
  date: string;
  entries: (TimeEntry & { minutes: number })[];
  totalMinutes: number;
  programmingMinutes: number;
}

interface MonthGroup {
  key: string; // YYYY-MM
  days: DayGroup[];
  reportedDays: number;
  totalMinutes: number;
  programmingMinutes: number;
  programmingPercent: number;
  averageMinutesPerDay: number;
  byType: { type: WorkType; minutes: number }[];
}

const pad = (n: number) => String(n).padStart(2, '0');

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const STEP_MINUTES = 5;
const MAX_MINUTES = 24 * 60 - STEP_MINUTES; // 23:55

/** Zaokrągla godzinę HH:mm do najbliższej pełnej wielokrotności 5 minut. */
function roundTime(time: string): string {
  if (!time) return time;
  const rounded = Math.min(Math.round(toMinutes(time) / STEP_MINUTES) * STEP_MINUTES, MAX_MINUTES);
  return `${pad(Math.floor(rounded / 60))}:${pad(rounded % 60)}`;
}

function nowTime(): string {
  const d = new Date();
  return roundTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

@Component({
  selector: 'app-root',
  imports: [FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly api = inject(EntriesService);

  protected readonly entries = signal<TimeEntry[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly types = WORK_TYPES;
  /** Poprzednie dni rozwinięte ręcznie przez użytkownika. */
  protected readonly expandedDays = signal<ReadonlySet<string>>(new Set());

  protected date = today();
  protected start = nowTime();
  protected end = nowTime();
  protected type: WorkType = 'programowanie';
  protected description = '';

  protected readonly days = computed<DayGroup[]>(() => {
    const map = new Map<string, DayGroup>();
    for (const e of this.entries()) {
      const minutes = toMinutes(e.end) - toMinutes(e.start);
      let group = map.get(e.date);
      if (!group) {
        group = { date: e.date, entries: [], totalMinutes: 0, programmingMinutes: 0 };
        map.set(e.date, group);
      }
      group.entries.push({ ...e, minutes });
      group.totalMinutes += minutes;
      if (e.type === 'programowanie') group.programmingMinutes += minutes;
    }
    const groups = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
    groups.forEach((g) => g.entries.sort((a, b) => a.start.localeCompare(b.start)));
    return groups;
  });

  /** Dni pogrupowane po miesiącach (od najnowszego) wraz z podsumowaniem miesiąca. */
  protected readonly months = computed<MonthGroup[]>(() => {
    const map = new Map<string, DayGroup[]>();
    for (const day of this.days()) {
      const key = day.date.slice(0, 7);
      const list = map.get(key);
      if (list) list.push(day);
      else map.set(key, [day]);
    }
    return [...map.entries()].map(([key, days]) => {
      const totalMinutes = days.reduce((s, d) => s + d.totalMinutes, 0);
      const programmingMinutes = days.reduce((s, d) => s + d.programmingMinutes, 0);
      const byType = WORK_TYPES.map((type) => ({
        type,
        minutes: days
          .flatMap((d) => d.entries)
          .filter((e) => (e.type ?? 'inne') === type)
          .reduce((s, e) => s + e.minutes, 0),
      }));
      return {
        key,
        days,
        reportedDays: days.length,
        totalMinutes,
        programmingMinutes,
        programmingPercent: totalMinutes
          ? Math.round((programmingMinutes / totalMinutes) * 100)
          : 0,
        averageMinutesPerDay: days.length ? Math.round(totalMinutes / days.length) : 0,
        byType,
      };
    });
  });

  protected readonly grandTotal = computed(() =>
    this.days().reduce((sum, d) => sum + d.totalMinutes, 0),
  );

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.api.getAll().subscribe({
      next: (list) => this.entries.set(list),
      error: (err) => this.handleError(err),
    });
  }

  protected save(): void {
    this.error.set(null);
    this.start = roundTime(this.start);
    this.end = roundTime(this.end);
    if (!this.date || !this.start || !this.end || !this.type) {
      this.error.set('Uzupełnij wszystkie wymagane pola.');
      return;
    }
    if (this.end <= this.start) {
      this.error.set('Godzina zakończenia musi być późniejsza niż rozpoczęcia.');
      return;
    }
    const input: TimeEntryInput = {
      date: this.date,
      start: this.start,
      end: this.end,
      type: this.type,
      description: this.description.trim(),
    };
    const id = this.editingId();
    const request = id ? this.api.update(id, input) : this.api.add(input);

    this.saving.set(true);
    request.subscribe({
      next: (saved) => {
        this.entries.update((list) =>
          id ? list.map((e) => (e.id === id ? saved : e)) : [...list, saved],
        );
        this.saving.set(false);
        this.expand(saved.date); // pokaż wpis, nawet jeśli dotyczy poprzedniego dnia
        this.resetForm();
      },
      error: (err) => {
        this.saving.set(false);
        this.handleError(err);
      },
    });
  }

  protected edit(entry: TimeEntry): void {
    this.error.set(null);
    this.editingId.set(entry.id);
    this.date = entry.date;
    this.start = roundTime(entry.start);
    this.end = roundTime(entry.end);
    this.type = entry.type ?? 'inne';
    this.description = entry.description ?? '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected cancelEdit(): void {
    this.error.set(null);
    this.resetForm();
  }

  protected remove(entry: TimeEntry): void {
    if (!confirm(`Usunąć wpis ${entry.date} ${entry.start}–${entry.end}?`)) return;
    this.api.remove(entry.id).subscribe({
      next: () => {
        this.entries.update((list) => list.filter((e) => e.id !== entry.id));
        if (this.editingId() === entry.id) this.resetForm();
      },
      error: (err) => this.handleError(err),
    });
  }

  protected formatMonth(key: string): string {
    const [year, month] = key.split('-').map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString('pl-PL', {
      month: 'long',
      year: 'numeric',
    });
  }

  protected isCurrentMonth(key: string): boolean {
    return key === today().slice(0, 7);
  }

  protected isToday(date: string): boolean {
    return date === today();
  }

  /** Bieżący dzień zawsze pokazuje szczegóły; poprzednie tylko po rozwinięciu. */
  protected isExpanded(date: string): boolean {
    return this.isToday(date) || this.expandedDays().has(date);
  }

  protected toggleDay(date: string): void {
    if (this.isToday(date)) return;
    this.expandedDays.update((set) => {
      const next = new Set(set);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }

  private expand(date: string): void {
    if (this.isToday(date) || this.expandedDays().has(date)) return;
    this.expandedDays.update((set) => new Set(set).add(date));
  }

  protected entriesLabel(count: number): string {
    if (count === 1) return '1 wpis';
    const lastDigit = count % 10;
    const lastTwo = count % 100;
    const few = lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14);
    return `${count} ${few ? 'wpisy' : 'wpisów'}`;
  }

  protected setNow(field: 'start' | 'end'): void {
    this[field] = nowTime();
  }

  /** Wywoływane po opuszczeniu pola godziny, gdy wpisano np. 08:07. */
  protected snap(field: 'start' | 'end'): void {
    this[field] = roundTime(this[field]);
  }

  protected formatDuration(minutes: number): string {
    return `${Math.floor(minutes / 60)}:${pad(minutes % 60)} h`;
  }

  protected formatDate(date: string): string {
    return new Date(date + 'T00:00:00').toLocaleDateString('pl-PL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  private resetForm(): void {
    this.editingId.set(null);
    this.date = today();
    this.start = nowTime();
    this.end = nowTime();
    this.type = 'programowanie';
    this.description = '';
  }

  private handleError(err: HttpErrorResponse): void {
    this.error.set(
      err.error?.error ??
        (err.status === 0 || err.status === 504
          ? 'Brak połączenia z serwerem API (uruchom: npm run server).'
          : `Błąd: ${err.message}`),
    );
  }
}
