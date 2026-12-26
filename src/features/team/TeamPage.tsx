import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Profile } from '@/features/auth/RequireProfile';
import { roleLabels } from '@/features/auth/roles';
import { stockNumber } from '@/features/stock/stock-format';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { jobLabels, teamQuery, type Job } from './team';

type Member =
  Database['public']['Functions']['get_team_members']['Returns'][number];

const jobs: { job: Job; description: string }[] = [
  {
    job: 'sewer',
    description: 'Dipilih saat potongan diserahkan untuk dijahit.',
  },
  { job: 'cutter', description: 'Dipilih saat hasil potong dicatat.' },
];

const isValidName = (name: string) =>
  name.trim().length >= 2 && name.trim().length <= 60;

function teamError(error: { code?: string }) {
  return new Error(
    error.code === '23505'
      ? 'Nama itu sudah ada di daftar. Tambahkan pembeda, misalnya nama panggilan.'
      : 'Daftar tim gagal disimpan. Periksa koneksi Anda, lalu coba lagi.',
  );
}

function MemberRow({ member }: { member: Member }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string>();
  const save = useMutation({
    async mutationFn(value: { name: string; active: boolean }) {
      const { error } = await getSupabaseClient().rpc('update_team_member', {
        p_id: member.id,
        p_name: value.name,
        p_active: value.active,
      });
      if (error) throw teamError(error);
    },
    async onSuccess() {
      await queryClient.invalidateQueries({ queryKey: teamQuery.queryKey });
      setDraft(undefined);
      toast.success('Daftar tim diperbarui.');
    },
    onError: (error) => toast.error(error.message),
  });

  if (draft !== undefined)
    return (
      <li className="p-4">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (isValidName(draft))
              save.mutate({ name: draft, active: member.active });
          }}
        >
          <div className="min-w-40 flex-1 space-y-1">
            <Label htmlFor={id}>Nama</Label>
            <Input
              id={id}
              autoFocus
              maxLength={60}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
          <Button
            type="submit"
            disabled={!isValidName(draft) || save.isPending}
          >
            {save.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => setDraft(undefined)}
          >
            Batal
          </Button>
        </form>
      </li>
    );

  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-32 flex-1 wrap-anywhere">
        <p className="font-semibold">{member.name}</p>
        {(!member.active || member.sewing > 0) && (
          <p className="text-sm text-muted-foreground">
            {[
              !member.active && 'Nonaktif',
              member.sewing > 0 &&
                `Sedang menjahit ${stockNumber.format(member.sewing)} pcs`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        aria-label={`Ubah nama ${member.name}`}
        disabled={save.isPending}
        onClick={() => setDraft(member.name)}
      >
        Ubah
      </Button>
      <Button
        type="button"
        variant="ghost"
        aria-label={`${member.active ? 'Nonaktifkan' : 'Aktifkan'} ${member.name}`}
        disabled={save.isPending}
        onClick={() =>
          save.mutate({ name: member.name, active: !member.active })
        }
      >
        {member.active ? 'Nonaktifkan' : 'Aktifkan'}
      </Button>
    </li>
  );
}

function JobSection({
  job,
  description,
  members,
}: {
  job: Job;
  description: string;
  members: Member[];
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const add = useMutation({
    async mutationFn() {
      const { error } = await getSupabaseClient().rpc('add_team_member', {
        p_name: name,
        p_job: job,
      });
      if (error) throw teamError(error);
    },
    async onSuccess() {
      toast.success(`${name.trim()} ditambahkan.`);
      setName('');
      await queryClient.invalidateQueries({ queryKey: teamQuery.queryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const active = members.filter((member) => member.active).length;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border bg-card"
    >
      <div className="space-y-3 border-b p-4">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {jobLabels[job]} ({stockNumber.format(active)})
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (isValidName(name) && !add.isPending) add.mutate();
          }}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={id}>Nama {jobLabels[job].toLowerCase()} baru</Label>
            <Input
              id={id}
              maxLength={60}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={!isValidName(name) || add.isPending}>
            {add.isPending ? 'Menyimpan…' : 'Tambah'}
          </Button>
        </form>
      </div>
      {members.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">Belum ada nama.</p>
      ) : (
        <ul className="divide-y">
          {members.map((member) => (
            <MemberRow key={member.id} member={member} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PicSection({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const pics = useQuery({
    queryKey: ['team-pics'],
    async queryFn({ signal }) {
      const { data, error } = await getSupabaseClient()
        .rpc('get_team_pics')
        .abortSignal(signal);
      if (error) throw new Error('Could not read the PIC accounts.');
      return data;
    },
  });

  return (
    <section
      aria-labelledby="team-pics"
      className="rounded-2xl border bg-card lg:col-span-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="min-w-48 flex-1">
          <h2 id="team-pics" className="text-lg font-semibold">
            PIC Hanca dan PIC Finishing
          </h2>
          <p className="text-sm text-muted-foreground">
            PIC masuk ke WMS dengan akunnya sendiri. Role-nya diatur Super Admin
            di Kelola Pengguna.
          </p>
        </div>
        {isSuperAdmin && (
          <Button asChild variant="outline">
            <Link to="/users">Kelola Pengguna</Link>
          </Button>
        )}
      </div>
      {pics.isPending && (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          Memuat PIC…
        </p>
      )}
      {pics.isError && (
        <div role="alert" className="space-y-3 p-4">
          <p className="text-sm text-danger-foreground">
            Daftar PIC gagal dimuat.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void pics.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {pics.data?.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">
          Belum ada akun dengan role PIC.
        </p>
      )}
      {pics.data && pics.data.length > 0 && (
        <ul className="divide-y">
          {pics.data.map((pic) => (
            <li
              key={pic.id}
              className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 px-4 py-2 wrap-anywhere"
            >
              <span className="font-semibold">{pic.name}</span>
              <span className="text-sm text-muted-foreground">
                {roleLabels[pic.role]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TeamPage() {
  const profile = useOutletContext<Profile>();
  const team = useQuery(teamQuery);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Tim</h1>
        <p className="text-sm text-muted-foreground">
          Orang yang mengerjakan produksi. Nama yang dinonaktifkan tidak muncul
          lagi di pilihan, tetapi catatan lamanya tetap ada.
        </p>
      </div>
      {team.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Memuat tim…
        </p>
      )}
      {team.isError && (
        <div role="alert" className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-danger-foreground">
            Daftar tim gagal dimuat. Periksa koneksi Anda, lalu coba lagi.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void team.refetch()}
          >
            Coba lagi
          </Button>
        </div>
      )}
      {team.data && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {jobs.map(({ job, description }) => (
            <JobSection
              key={job}
              job={job}
              description={description}
              members={team.data.filter((member) => member.job === job)}
            />
          ))}
          <PicSection isSuperAdmin={profile.role === 'super_admin'} />
        </div>
      )}
    </div>
  );
}
