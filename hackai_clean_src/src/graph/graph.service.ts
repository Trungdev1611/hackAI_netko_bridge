import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from '@microsoft/microsoft-graph-client';
import { TokenCredentialAuthenticationProvider } from '@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials';
import {
  ClientSecretCredential,
  DeviceCodeCredential,
  type AccessToken,
} from '@azure/identity';
import {
  ConfidentialClientApplication,
  type AccountInfo,
  type AuthenticationResult,
} from '@azure/msal-node';

@Injectable()
export class GraphService implements OnModuleInit {
  private client: Client | null = null;
  private readonly log = new Logger(GraphService.name);
  private authMode: 'client_secret' | 'device_code' | 'auth_code' = 'client_secret';
  private cca: ConfidentialClientApplication | null = null;
  private delegatedAccount: AccountInfo | null = null;
  private delegatedScopes: string[] = [];
  private tenantId = '';
  private clientId = '';
  private clientSecret = '';
  private redirectUri = '';
  private frontendUrl = '';
  private deviceLoginMessage: string | null = null;
  private deviceLoginUrl: string | null = null;
  private deviceLoginCode: string | null = null;
  private deviceHasToken = false;
  private deviceLoginInProgress = false;
  private deviceCredential: DeviceCodeCredential | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const tenantId = this.config.get<string>('GRAPH_TENANT_ID')?.trim() ?? '';
    const clientId = this.config.get<string>('GRAPH_CLIENT_ID')?.trim() ?? '';
    const clientSecret =
      this.config.get<string>('GRAPH_CLIENT_SECRET')?.trim() ?? '';
    const mode = (
      this.config.get<string>('GRAPH_AUTH_MODE') ?? 'auto'
    ).toLowerCase();
    this.frontendUrl =
      this.config.get<string>('WEB_APP_URL')?.trim() ?? 'http://localhost:5173';
    this.redirectUri =
      this.config.get<string>('GRAPH_REDIRECT_URI')?.trim() ??
      'http://localhost:3000/graph/callback';
    this.tenantId = tenantId;
    this.clientId = clientId;
    this.clientSecret = clientSecret;

    if (!tenantId || !clientId) {
      this.log.warn(
        'Graph chưa cấu hình: cần GRAPH_TENANT_ID và GRAPH_CLIENT_ID.',
      );
      return;
    }

    this.delegatedScopes = parseScopes(
      this.config.get<string>('GRAPH_DELEGATED_SCOPES'),
      // [
      //   'openid',
      //   'profile',
      //   'offline_access',
      //   'User.Read',
      //   'Files.Read.All',
      //   'ChannelMessage.Send',

      //   'Team.ReadBasic.All',
      //   'Channel.ReadBasic.All',
    
      //   'User.Read.All',
      // ],
      [
        'openid', //ok
        'profile', //ok
        'offline_access',//ok
        'User.Read',//ok
        'Files.ReadWrite.All',//ok
        'ChannelMessage.Send',//ok

        //thiếu Team.ReadBasic.All, Channel.ReadBasic.All, User.Read.All
      ]
    );

    const useAuthCode = mode === 'auth_code';
    const useDeviceCode =
      mode === 'device_code' || (mode === 'auto' && !clientSecret);
    this.authMode = useAuthCode
      ? 'auth_code'
      : useDeviceCode
        ? 'device_code'
        : 'client_secret';

    if (this.authMode === 'auth_code') {
      if (!clientSecret) {
        this.log.warn(
          'GRAPH_AUTH_MODE=auth_code cần GRAPH_CLIENT_SECRET để đổi code lấy token.',
        );
        return;
      }
      this.cca = new ConfidentialClientApplication({
        auth: {
          clientId,
          authority: `https://login.microsoftonline.com/${tenantId}`,
          clientSecret,
        },
      });
      const authProvider = {
        getAccessToken: async () => this.getDelegatedAccessToken(),
      };
      this.client = Client.initWithMiddleware({ authProvider });
      this.log.log('Graph auth mode: auth_code (delegated via web login)');
      return;
    }

    const credential = this.authMode === 'device_code'
      ? new DeviceCodeCredential({
          tenantId,
          clientId,
          userPromptCallback: (info) => {
            this.deviceLoginMessage = info.message;
            const parsed = parseDeviceCodeMessage(info.message);
            this.deviceLoginUrl = parsed.url;
            this.deviceLoginCode = parsed.code;
            this.log.warn('=== Microsoft Device Code Login ===');
            this.log.warn(info.message);
            this.log.warn('=== End Device Code Login ===');
          },
        })
      : new ClientSecretCredential(tenantId, clientId, clientSecret);
    if (this.authMode === 'device_code') {
      this.deviceCredential = credential as DeviceCodeCredential;
    }

    const scopes = this.authMode === 'device_code'
      ? this.delegatedScopes
      : ['https://graph.microsoft.com/.default'];
    const authProvider =
      this.authMode === 'device_code'
        ? {
            getAccessToken: async (): Promise<string> => {
              const token = (await credential.getToken(
                scopes,
              )) as AccessToken | null;
              if (!token?.token) {
                throw new Error('Không lấy được token device code từ Microsoft.');
              }
              this.deviceHasToken = true;
              this.deviceLoginCode = null;
              this.deviceLoginUrl = null;
              this.deviceLoginMessage = null;
              return token.token;
            },
          }
        : new TokenCredentialAuthenticationProvider(credential, {
            scopes,
          });
    this.client = Client.initWithMiddleware({ authProvider });
    this.log.log(
      `Graph auth mode: ${this.authMode === 'device_code' ? 'device_code (delegated)' : 'client_secret (application)'}`,
    );
  }

  async buildAuthCodeUrl(): Promise<string> {
    if (this.authMode !== 'auth_code' || !this.cca) {
      throw new Error('Auth code login chưa bật (cần GRAPH_AUTH_MODE=auth_code).');
    }
    return this.cca.getAuthCodeUrl({
      scopes: this.delegatedScopes,
      redirectUri: this.redirectUri,
      prompt: 'select_account',
    });
  }

  async handleAuthCode(code: string): Promise<void> {
    if (this.authMode !== 'auth_code' || !this.cca) {
      throw new Error('Auth code login chưa bật (cần GRAPH_AUTH_MODE=auth_code).');
    }
    const token = await this.cca.acquireTokenByCode({
      code,
      scopes: this.delegatedScopes,
      redirectUri: this.redirectUri,
    });
    this.rememberDelegatedAccount(token);
  }

  getFrontendUrl(): string {
    return this.frontendUrl;
  }

  getAuthStatus() {
    return {
      configured: this.isConfigured(),
      mode: this.authMode,
      needsWebLogin:
        this.authMode === 'auth_code' && this.delegatedAccount === null,
      account:
        this.delegatedAccount?.username ??
        this.delegatedAccount?.name ??
        null,
      deviceLoginMessage:
        this.authMode === 'device_code' ? this.deviceLoginMessage : null,
      deviceLoginUrl:
        this.authMode === 'device_code' ? this.deviceLoginUrl : null,
      deviceLoginCode:
        this.authMode === 'device_code' ? this.deviceLoginCode : null,
      hasDelegatedToken:
        this.authMode === 'auth_code'
          ? this.delegatedAccount !== null
          : this.authMode === 'device_code'
            ? this.deviceHasToken
            : false,
      deviceLoginInProgress:
        this.authMode === 'device_code' ? this.deviceLoginInProgress : false,
    };
  }

  ensureDeviceCodeLoginStarted(): void {
    if (this.authMode !== 'device_code' || !this.deviceCredential) return;
    if (this.deviceHasToken || this.deviceLoginInProgress) return;
    this.deviceLoginInProgress = true;
    const scopes = this.delegatedScopes;
    void this.deviceCredential
      .getToken(scopes)
      .then((token) => {
        if (token?.token) {
          this.deviceHasToken = true;
          this.deviceLoginCode = null;
          this.deviceLoginUrl = null;
          this.deviceLoginMessage = null;
        }
      })
      .catch((e: unknown) => {
        this.log.warn(
          `Device code login failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      })
      .finally(() => {
        this.deviceLoginInProgress = false;
      });
  }

  private async getDelegatedAccessToken(): Promise<string> {
    if (this.authMode !== 'auth_code' || !this.cca || !this.delegatedAccount) {
      throw new Error(
        'Chưa đăng nhập Microsoft. Bấm "Login Microsoft" trên web trước khi gọi Graph.',
      );
    }
    const token = await this.cca.acquireTokenSilent({
      account: this.delegatedAccount,
      scopes: this.delegatedScopes,
    });
    this.rememberDelegatedAccount(token);
    if (!token?.accessToken) {
      throw new Error('Không lấy được access token từ Microsoft.');
    }
    return token.accessToken;
  }

  private rememberDelegatedAccount(token: AuthenticationResult | null): void {
    if (token?.account) {
      this.delegatedAccount = token.account;
      return;
    }
    if (token?.idTokenClaims && this.delegatedAccount) {
      return;
    }
    if (!this.delegatedAccount) {
      throw new Error(
        'Không nhận được account sau khi login Microsoft. Kiểm tra scope openid/profile.',
      );
    }
  }

  getClient(): Client {
    if (!this.client) {
      throw new Error(
        'Microsoft Graph chưa cấu hình. Đặt GRAPH_TENANT_ID, GRAPH_CLIENT_ID và (GRAPH_CLIENT_SECRET hoặc GRAPH_AUTH_MODE=device_code) trong .env',
      );
    }
    return this.client;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }
}

function parseScopes(raw: string | undefined, fallback: string[]): string[] {
  const arr = (raw ?? '')
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return arr.length ? arr : fallback;
}

function parseDeviceCodeMessage(msg: string): { url: string | null; code: string | null } {
  const urlMatch = msg.match(/https?:\/\/[^\s)]+/i);
  const codeMatch =
    msg.match(/\bcode\s+([A-Z0-9-]{6,})\b/i) ??
    msg.match(/\benter\s+the\s+code\s+([A-Z0-9-]{6,})\b/i) ??
    msg.match(/\b([A-Z0-9]{8,})\b/);
  return {
    url: urlMatch?.[0] ?? null,
    code: codeMatch?.[1] ?? null,
  };
}
