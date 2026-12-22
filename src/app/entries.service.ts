import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export const WORK_TYPES = ['programowanie', 'spotkanie', 'organizacja', 'urlop', 'inne'] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export interface TimeEntry {
  id: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:mm
  end: string; // HH:mm
  type: WorkType;
  description: string;
}

export type TimeEntryInput = Omit<TimeEntry, 'id'>;

@Injectable({ providedIn: 'root' })
export class EntriesService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/entries';

  getAll(): Observable<TimeEntry[]> {
    return this.http.get<TimeEntry[]>(this.url);
  }

  add(entry: TimeEntryInput): Observable<TimeEntry> {
    return this.http.post<TimeEntry>(this.url, entry);
  }

  update(id: string, entry: TimeEntryInput): Observable<TimeEntry> {
    return this.http.put<TimeEntry>(`${this.url}/${id}`, entry);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}
