import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import {
  EntriesService,
  TimeEntry,
  TimeEntryInput,
  WORK_TYPES,
  WorkType,
} from './entries.service';

interface DayGroup {
  date: string;
  entries: (TimeEntry & { minutes: number })[];
  totalMinutes: number;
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
  const rounded = Math.min(
    Math.round(toMinutes(time) / STEP_MINUTES) * STEP_MINUTES,
    MAX_MINUTES,
  );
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
        group = { date: e.date, entries: [], totalMinutes: 0 };
        map.set(e.date, group);
      }
      group.entries.push({ ...e, minutes });
      group.totalMinutes += minutes;
    }
    const groups = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
    groups.forEach((g) => g.entries.sort((a, b) => a.start.localeCompare(b.start)));
    return groups;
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
