import { BadRequestException, Injectable } from '@nestjs/common';
import { GraphService } from '../graph/graph.service';
import { PrismaService } from '../prisma/prisma.service';
import { NICKNAME_SEEDS } from './nickname-seeds';

type GraphUserLite = {
  id: string;
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
};

@Injectable()
export class UserMapService {
  constructor(
    private readonly graph: GraphService,
    private readonly prisma: PrismaService,
  ) {}

  async listMappings() {
    return this.prisma.userMapping.findMany({
      orderBy: { nickname: 'asc' },
    });
  }

  /**
   * Lưu map sau popup: tra Graph theo email, ghi microsoftId + displayName.
   */
  async bulkUpsertFromEmails(
    mappings: { nickname: string; email: string }[],
  ): Promise<{
    saved: number;
    errors: { nickname: string; error: string }[];
  }> {
    if (!this.graph.isConfigured()) {
      throw new BadRequestException(
        'Graph chưa cấu hình — đặt GRAPH_TENANT_ID, GRAPH_CLIENT_ID và (GRAPH_CLIENT_SECRET hoặc GRAPH_AUTH_MODE=device_code)',
      );
    }
    const client = this.graph.getClient();
    const errors: { nickname: string; error: string }[] = [];
    let saved = 0;

    for (const raw of mappings ?? []) {
      const nickname = raw.nickname?.trim() ?? '';
      const email = raw.email?.trim() ?? '';
      if (!nickname || !email) {
        errors.push({
          nickname: nickname || '(trống)',
          error: 'Thiếu nickname hoặc email',
        });
        continue;
      }
      try {
        const user =
          (await this.findUserByEmail(client, email)) ??
          (await this.findUserByEmail(client, email.toLowerCase()));
        if (!user?.id) {
          errors.push({
            nickname,
            error: `Không tìm thấy user Azure AD với mail/UPN: ${email}`,
          });
          continue;
        }
        const resolvedEmail =
          user.mail?.trim() ||
          user.userPrincipalName?.trim() ||
          email;
        await this.prisma.userMapping.upsert({
          where: { nickname },
          create: {
            nickname,
            email: resolvedEmail,
            displayName: user.displayName ?? null,
            source: 'graph_verified',
            microsoftId: user.id,
          },
          update: {
            email: resolvedEmail,
            displayName: user.displayName ?? null,
            source: 'graph_verified',
            microsoftId: user.id,
          },
        });
        saved++;
      } catch (e: unknown) {
        errors.push({
          nickname,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }

    return { saved, errors };
  }

  /**
   * Một trang user từ Graph (không phân trang UI) — tối đa 500.
   * Cần User.Read.All (Application).
   */
  async listAzureUsersPreview(top: number): Promise<{
    value: GraphUserLite[];
    count: number;
    requestedTop: number;
  }> {
    if (!this.graph.isConfigured()) {
      throw new BadRequestException(
        'Graph chưa cấu hình — đặt GRAPH_TENANT_ID, GRAPH_CLIENT_ID và (GRAPH_CLIENT_SECRET hoặc GRAPH_AUTH_MODE=device_code)',
      );
    }
    const capped = Math.min(500, Math.max(1, top));
    const client = this.graph.getClient();
    const res = (await client
      .api('/users')
      .select('id,displayName,mail,userPrincipalName')
      .top(capped)
      .get()) as { value?: GraphUserLite[] };
    const value = res.value ?? [];
    return {
      value,
      count: value.length,
      requestedTop: capped,
    };
  }

  /**
   * Đồng bộ từ Graph: thử khớp email đoán; nếu không có thì lưu email đoán (guess_only).
   */
  async syncFromGraph(): Promise<{
    synced: number;
    verified: number;
    guessOnly: number;
    errors: string[];
  }> {
    if (!this.graph.isConfigured()) {
      throw new Error(
        'Graph chưa cấu hình — không thể đồng bộ user từ Azure AD',
      );
    }
    const client = this.graph.getClient();
    const allUsers = await this.listAllGraphUsers(client);
    const byMail = new Map<string, GraphUserLite>();
    for (const u of allUsers) {
      const m = (u.mail ?? '').trim().toLowerCase();
      const upn = (u.userPrincipalName ?? '').trim().toLowerCase();
      if (m) byMail.set(m, u);
      if (upn) byMail.set(upn, u);
    }

    let verified = 0;
    let guessOnly = 0;
    const errors: string[] = [];

    for (const seed of NICKNAME_SEEDS) {
      const key = seed.guessedEmail.trim().toLowerCase();
      let user: GraphUserLite | undefined = byMail.get(key);
      if (!user) {
        user =
          (await this.findUserByEmail(client, seed.guessedEmail)) ??
          undefined;
        if (user?.mail || user?.userPrincipalName) {
          const k = (user.mail ?? user.userPrincipalName ?? '').toLowerCase();
          if (k) byMail.set(k, user);
        }
      }

      try {
        if (user?.id) {
          const email =
            user.mail?.trim() ||
            user.userPrincipalName?.trim() ||
            seed.guessedEmail;
          await this.prisma.userMapping.upsert({
            where: { nickname: seed.nickname },
            create: {
              nickname: seed.nickname,
              email,
              displayName: user.displayName ?? null,
              source: 'graph_verified',
              microsoftId: user.id,
            },
            update: {
              email,
              displayName: user.displayName ?? null,
              source: 'graph_verified',
              microsoftId: user.id,
            },
          });
          verified++;
        } else {
          await this.prisma.userMapping.upsert({
            where: { nickname: seed.nickname },
            create: {
              nickname: seed.nickname,
              email: seed.guessedEmail,
              displayName: null,
              source: 'guess_only',
              microsoftId: null,
            },
            update: {
              email: seed.guessedEmail,
              source: 'guess_only',
              microsoftId: null,
            },
          });
          guessOnly++;
        }
      } catch (e: unknown) {
        errors.push(
          `${seed.nickname}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }

    return {
      synced: NICKNAME_SEEDS.length,
      verified,
      guessOnly,
      errors,
    };
  }

  /** Seed DB chỉ từ danh sách đoán — không cần Graph */
  async seedGuessesOnly() {
    let n = 0;
    for (const seed of NICKNAME_SEEDS) {
      await this.prisma.userMapping.upsert({
        where: { nickname: seed.nickname },
        create: {
          nickname: seed.nickname,
          email: seed.guessedEmail,
          source: 'guess_only',
        },
        update: {
          email: seed.guessedEmail,
        },
      });
      n++;
    }
    return { seeded: n };
  }

  private async listAllGraphUsers(client: ReturnType<GraphService['getClient']>) {
    const all: GraphUserLite[] = [];
    let next: string | undefined =
      '/users?$select=id,displayName,mail,userPrincipalName&$top=999';

    for (let i = 0; i < 200 && next; i++) {
      const path = next.startsWith('http')
        ? next.replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/i, '')
        : next;
      const res = (await client.api(path).get()) as {
        value?: GraphUserLite[];
        '@odata.nextLink'?: string;
      };
      if (res.value?.length) all.push(...res.value);
      next = res['@odata.nextLink'];
    }
    return all;
  }

  private async findUserByEmail(
    client: ReturnType<GraphService['getClient']>,
    email: string,
  ): Promise<GraphUserLite | null> {
    const safe = email.replace(/'/g, "''");
    const filters = [
      `mail eq '${safe}'`,
      `userPrincipalName eq '${safe}'`,
    ];
    for (const f of filters) {
      const res = (await client
        .api('/users')
        .filter(f)
        .top(1)
        .select('id,displayName,mail,userPrincipalName')
        .get()) as { value?: GraphUserLite[] };
      const u = res.value?.[0];
      if (u?.id) return u;
    }
    return null;
  }
}
