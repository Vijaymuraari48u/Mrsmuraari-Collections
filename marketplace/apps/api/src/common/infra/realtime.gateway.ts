import { Global, Logger, Module } from '@nestjs/common';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { env } from '../../config/env';
import { TokenService } from '../auth/token.service';

/**
 * Socket.IO channel for live admin / vendor updates (voice announcements,
 * new orders, stock alerts). Clients authenticate with their JWT; each
 * principal only joins its own rooms, so vendors never receive another
 * vendor's events.
 */
@WebSocketGateway({ path: '/realtime', cors: { origin: () => env.corsOrigins, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly log = new Logger('Realtime');
  @WebSocketServer() server: Server;

  constructor(private readonly tokens: TokenService) {}

  handleConnection(client: Socket): void {
    const token = String(client.handshake.auth?.token ?? '');
    const p = token ? this.tokens.verify(token) : null;
    if (!p) { client.disconnect(true); return; }
    if (p.typ === 'admin') void client.join('admins');
    if (p.typ === 'vendor') void client.join(`vendor:${p.vendorId}`);
    if (p.typ === 'affiliate') void client.join(`affiliate:${p.sub}`);
    if (p.typ === 'customer') void client.join(`customer:${p.sub}`);
  }

  toAdmins(event: string, payload: unknown): void { this.server?.to('admins').emit(event, payload); }
  toVendor(vendorId: number, event: string, payload: unknown): void { this.server?.to(`vendor:${vendorId}`).emit(event, payload); }
  toAffiliate(id: number, event: string, payload: unknown): void { this.server?.to(`affiliate:${id}`).emit(event, payload); }
  toCustomer(id: number, event: string, payload: unknown): void { this.server?.to(`customer:${id}`).emit(event, payload); }
}

@Global()
@Module({ providers: [RealtimeGateway], exports: [RealtimeGateway] })
export class RealtimeModule {}
