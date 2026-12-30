import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { appConfig } from '../app-config';
import { PermissionService } from '../services/permission.service';

interface RouteLabel { number: number; color: string; }
interface Fiber { number: number; color: string; signalDetails: string; }
interface RouteDetails { routes: RouteLabel[]; route: RouteLabel; fibers: Fiber[]; }
interface Edit { fiber: number; draft: string; saving: boolean; error: string; }

@Component({
  selector: 'app-fiber-route',
  imports: [RouterLink],
  templateUrl: './fiber-route.html',
  styleUrl: './fiber-route.scss',
})
export class FiberRoute {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = `${appConfig.apiUrl}/fiber-routes`;
  readonly permissions = inject(PermissionService);
  readonly data = signal<RouteDetails | null>(null);
  readonly routes = signal<RouteLabel[]>([]);
  readonly routeDescriptions: Partial<Record<number, string>> = {
    1: 'Via Sripuram, Saraswarthipuram, Samudeeswari Nagar, Subbarayan Nagar, Ranga Nagar',
    2: 'Rangathasamy 1st and 2nd Streets, Padasalai Street, Soloman Colony, Vellappan Street',
    3: 'Soundramman Street, Kumarasamy Street, Parvathipuram',
    4: 'Shankar Nagar, Pammal LIC Colony',
    5: 'Devaraj Street, Navamani Street, Nehru Street, Jeevanandam Street, Champars Colony',
    6: 'Pillaiyar Koil Street, MC Raja Street, Thiruneermalai Road, MGR Salai, Pavan',
    7: 'Abdul Kalam Road, Thiruneermalai Road Magnum, RK',
    8: 'Brown core hold on 2nd Street',
    9: 'Green core hold on 2nd Street',
    10: 'Blue core hold on 2nd Street',
    11: 'Orange core – Shankar Nagar Chromepet, Adaikalam Nagar, BMC, New Colony',
  };
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly editor = signal<Edit | null>(null);
  readonly notice = signal('');
  readonly search = signal('');
  readonly visibleFibers = computed(() => {
    const query = this.search().trim().toLowerCase();
    const fibers = this.data()?.fibers ?? [];
    const editedFiber = this.editor()?.fiber;
    return query ? fibers.filter(fiber => fiber.number === editedFiber
      || fiber.signalDetails.toLowerCase().includes(query)) : fibers;
  });
  readonly swatches: Record<string, string> = {
    Blue: '#0355d9', Green: '#03b24c', Orange: '#e36904', Violet: '#6530a3', Red: '#dd0013',
    Brown: '#75401f', Black: '#212529', Clear: 'transparent', 'Clear / Light Blue': '#a7d8fb',
    'Half White': 'linear-gradient(90deg, white 50%, #e5e0d2 50%)',
    Yellow: '#efc313', Pink: '#f282b3', White: '#fff',
  };

  constructor() {
    inject(ActivatedRoute).paramMap.pipe(
      map(params => params.get('route')),
      distinctUntilChanged(),
      switchMap(route => this.http.get<RouteDetails>(`${this.api}/${encodeURIComponent(route ?? '')}`).pipe(
        map(data => ({ data, loading: false, error: '' })),
        catchError(error => of({ data: null, loading: false, error: error.error?.message || 'Unable to load this route.' })),
        startWith({ data: null, loading: true, error: '' })
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      this.data.set(result.data);
      if (result.data) this.routes.set(result.data.routes);
      this.loading.set(result.loading);
      this.loadError.set(result.error);
      this.editor.set(null);
      this.notice.set('');
    });
  }

  edit(fiber: Fiber) {
    this.notice.set('');
    this.editor.set({ fiber: fiber.number, draft: fiber.signalDetails, saving: false, error: '' });
  }

  changeDraft(draft: string) {
    this.editor.update(edit => edit ? { ...edit, draft, error: '' } : null);
  }

  save() {
    const data = this.data();
    const edit = this.editor();
    if (!data || !edit || edit.saving || !this.permissions.isAdmin()) return;
    const saving = { ...edit, saving: true, error: '' };
    this.editor.set(saving);
    this.http.patch<{ signalDetails: string }>(`${this.api}/${data.route.number}/${edit.fiber}`, {
      signalDetails: edit.draft,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ signalDetails }) => {
        if (this.editor() !== saving) return;
        this.data.set({ ...data, fibers: data.fibers.map(fiber => fiber.number === edit.fiber
          ? { ...fiber, signalDetails } : fiber) });
        this.editor.set(null);
        this.notice.set(`Signal details saved for fiber ${edit.fiber}.`);
      },
      error: error => {
        if (this.editor() !== saving) return;
        this.editor.set({ ...edit, error: error.error?.message || 'Unable to save signal details.' });
      },
    });
  }
}
