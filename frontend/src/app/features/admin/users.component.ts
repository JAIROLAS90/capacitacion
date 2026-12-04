import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AdminUser, Agency, Role } from '../../core/models';

@Component({
  selector: 'app-users',
  imports: [ReactiveFormsModule, FormsModule, DatePipe],
  template: `
    <div class="row" style="margin-bottom:16px">
      <div><div class="kick">Panel de administración</div><h2 style="margin:0">Usuarios y roles</h2></div>
      <span class="spacer"></span>
      <button class="btn ghost" (click)="showAgency.set(!showAgency())">Agencias</button>
      <button class="btn fill" (click)="showCreate.set(true)">+ Nuevo usuario</button>
    </div>
    <div class="error" role="alert">{{ error() }}</div>

    @if (showAgency()) {
      <div class="soft" style="margin-bottom:16px">
        <h4>Agencias</h4>
        <p class="hint">{{ agenciesText() }}</p>
        <form class="row" (ngSubmit)="addAgency()">
          <input class="input" style="max-width:320px" name="ag" [(ngModel)]="newAgency" maxlength="80" placeholder="Nombre de la nueva agencia" />
          <button class="btn sm fill" [disabled]="newAgency.trim().length < 2">Agregar</button>
        </form>
      </div>
    }

    <div class="toolbar">
      <div class="field"><label for="f">Buscar</label><input id="f" class="input" [ngModel]="filter()" (ngModelChange)="filter.set($event)" placeholder="Nombre, usuario o agencia" /></div>
      <span class="hint">{{ filtered().length }} de {{ users().length }} usuarios</span>
    </div>

    <div class="table-wrap">
      <table>
        <tr><th>Persona</th><th>Rol</th><th>Agencia</th><th>Estado</th><th>Último ingreso</th><th style="width:300px">Acciones</th></tr>
        @for (u of filtered(); track u.id) {
          <tr>
            <td><b>{{ u.fullName }}</b><br /><span class="muted">{{ u.username }}{{ u.email ? ' · ' + u.email : '' }}</span></td>
            <td>
              <select class="input" style="min-height:34px;padding:4px 8px" [ngModel]="u.role" (ngModelChange)="update(u, { role: $event })" [disabled]="u.id === me()" [attr.aria-label]="'Rol de ' + u.fullName">
                <option value="COLABORADOR">Colaborador</option><option value="ADMIN">Administrador</option>
              </select>
            </td>
            <td>
              <select class="input" style="min-height:34px;padding:4px 8px" [ngModel]="u.agencyId" (ngModelChange)="update(u, { agencyId: $event })" [attr.aria-label]="'Agencia de ' + u.fullName">
                <option [ngValue]="null">—</option>
                @for (a of agencies(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
              </select>
            </td>
            <td>
              <span class="chip" [class.ok]="u.isActive" [class.no]="!u.isActive">{{ u.isActive ? 'Activo' : 'Inactivo' }}</span>
              @if (u.mustChangePassword) { <span class="chip warn">Clave temporal</span> }
              @if (u.locked) { <span class="chip no">Bloqueado</span> }
            </td>
            <td>{{ u.lastLoginAt ? (u.lastLoginAt | date: 'short') : 'Nunca' }}</td>
            <td>
              <div class="row" style="gap:6px">
                <button class="btn sm ghost" (click)="resetPassword(u)">Restablecer clave</button>
                @if (u.id !== me()) {
                  <button class="btn sm ghost" (click)="update(u, { isActive: !u.isActive })">{{ u.isActive ? 'Desactivar' : 'Activar' }}</button>
                  <button class="btn sm danger" (click)="remove(u)">Eliminar</button>
                }
              </div>
            </td>
          </tr>
        } @empty { <tr><td colspan="6" class="muted">Sin usuarios.</td></tr> }
      </table>
    </div>

    @if (showCreate()) {
      <div class="modal-back" (click)="closeCreate()">
        <form class="modal" role="dialog" aria-modal="true" aria-label="Nuevo usuario" [formGroup]="form" (ngSubmit)="create()" (click)="$event.stopPropagation()">
          <h3>Nuevo usuario</h3>
          <div class="g2" style="gap:14px">
            <div class="field"><label for="un">Usuario</label><input id="un" formControlName="username" autocomplete="off" maxlength="40" placeholder="ej.: ana.perez" />
              <span class="hint">Letras, números, punto o guion (3 a 40).</span></div>
            <div class="field"><label for="fn">Nombre y apellido</label><input id="fn" formControlName="fullName" maxlength="120" /></div>
            <div class="field"><label for="em">Correo (opcional)</label><input id="em" type="email" formControlName="email" maxlength="150" /></div>
            <div class="field"><label for="ro">Rol</label>
              <select id="ro" formControlName="role"><option value="COLABORADOR">Colaborador</option><option value="ADMIN">Administrador</option></select></div>
            <div class="field"><label for="ag2">Agencia</label>
              <select id="ag2" formControlName="agencyId"><option [ngValue]="null">—</option>
                @for (a of agencies(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></div>
          </div>
          <div class="error" role="alert">{{ formError() }}</div>
          <div class="row"><button class="btn fill" [disabled]="form.invalid || busy()">Crear usuario</button><button type="button" class="btn ghost" (click)="closeCreate()">Cancelar</button></div>
        </form>
      </div>
    }

    @if (secret(); as s) {
      <div class="modal-back">
        <div class="modal" role="alertdialog" aria-modal="true" aria-label="Contraseña temporal">
          <h3>Contraseña temporal de {{ s.name }}</h3>
          <p>Entrégala por un canal seguro. <b>Solo se muestra esta vez</b>: el sistema no la guarda en texto claro. La persona deberá cambiarla en su primer ingreso.</p>
          <div class="row"><span class="secret">{{ s.password }}</span><button class="btn sm" (click)="copy(s.password)">{{ copied() ? 'Copiada' : 'Copiar' }}</button></div>
          <div class="row" style="margin-top:18px"><button class="btn fill" (click)="secret.set(null); copied.set(false)">Listo, ya la entregué</button></div>
        </div>
      </div>
    }
  `
})
export class UsersComponent {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  readonly users = signal<AdminUser[]>([]);
  readonly agencies = signal<Agency[]>([]);
  readonly filter = signal('');
  readonly error = signal('');
  readonly formError = signal('');
  readonly busy = signal(false);
  readonly showCreate = signal(false);
  readonly showAgency = signal(false);
  readonly secret = signal<{ name: string; password: string } | null>(null);
  readonly copied = signal(false);
  readonly me = computed(() => this.auth.user()?.id);
  readonly agenciesText = computed(() => this.agencies().map(a => a.name).join(' · '));
  newAgency = '';

  readonly filtered = computed(() => {
    const q = this.filter().trim().toLowerCase();
    return this.users().filter(u => !q || [u.fullName, u.username, u.agency ?? ''].some(v => v.toLowerCase().includes(q)));
  });

  readonly form = inject(FormBuilder).group({
    username: ['', [Validators.required, Validators.pattern(/^[a-zA-Z0-9._-]{3,40}$/)]],
    fullName: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
    email: ['', [Validators.email, Validators.maxLength(150)]],
    role: ['COLABORADOR' as Role, Validators.required],
    agencyId: [null as number | null]
  });

  constructor() {
    this.load();
  }

  async load() {
    try {
      const [u, a] = await Promise.all([this.api.users(), this.api.agencies()]);
      this.users.set(u);
      this.agencies.set(a);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  closeCreate() {
    this.showCreate.set(false);
    this.form.reset({ role: 'COLABORADOR', agencyId: null });
    this.formError.set('');
  }

  async create() {
    if (this.form.invalid) return;
    this.busy.set(true);
    this.formError.set('');
    try {
      const v = this.form.getRawValue();
      const r = await this.api.createUser({ username: v.username!.trim(), fullName: v.fullName!.trim(), email: v.email?.trim() || '', role: v.role!, agencyId: v.agencyId ?? null });
      this.secret.set({ name: v.fullName!, password: r.tempPassword });
      this.closeCreate();
      await this.load();
    } catch (e) {
      this.formError.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async update(u: AdminUser, patch: Partial<{ role: Role; agencyId: number | null; isActive: boolean }>) {
    if (patch.role === 'ADMIN' && !confirm(`¿Dar permisos de administrador a ${u.fullName}?`)) return this.load();
    this.error.set('');
    try {
      await this.api.updateUser(u.id, patch);
    } catch (e) {
      this.error.set(errorMessage(e));
    }
    await this.load();
  }

  async resetPassword(u: AdminUser) {
    if (!confirm(`Se generará una contraseña temporal para ${u.fullName} y se cerrarán sus sesiones. ¿Continuar?`)) return;
    try {
      const r = await this.api.resetPassword(u.id);
      this.secret.set({ name: u.fullName, password: r.tempPassword });
      await this.load();
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async remove(u: AdminUser) {
    if (!confirm(`¿Eliminar definitivamente a ${u.fullName}? Se borrarán también su avance y resultados. Si solo quieres impedir el acceso, usa «Desactivar».`)) return;
    try {
      await this.api.deleteUser(u.id);
      await this.load();
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async addAgency() {
    try {
      await this.api.createAgency(this.newAgency.trim());
      this.newAgency = '';
      await this.load();
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  copy(text: string) {
    navigator.clipboard.writeText(text).then(() => this.copied.set(true), () => {});
  }
}
