import {
  Injectable,
  NestMiddleware,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { NextFunction, Request, Response } from 'express';

/**
 * Middleware xác thực JWT theo kiến trúc SOA
 * Gọi HTTP sang Auth Service (http://localhost:3000/auth) để kiểm tra token
 */
@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  async use(req: Request, _res: Response, next: NextFunction) {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
      throw new UnauthorizedException(
        'Không tìm thấy token xác thực (Yêu cầu Authorization: Bearer <token>)',
      );
    }

    const authUrl = this.config.get<string>('AUTH_URL') || 'http://localhost:3000';

    try {
      let resData: any;
      try {
        const response = await firstValueFrom(
          this.http.get(`${authUrl}/auth`, {
            headers: { Authorization: authHeader },
            timeout: 5000,
          }),
        );
        resData = response.data;
      } catch (getErr: any) {
        if (getErr?.response?.status === 404 || getErr?.response?.status === 405) {
          const postResponse = await firstValueFrom(
            this.http.post(
              `${authUrl}/auth`,
              {},
              { headers: { Authorization: authHeader }, timeout: 5000 },
            ),
          );
          resData = postResponse.data;
        } else {
          throw getErr;
        }
      }

      (req as any).user = resData?.payload ?? resData;
      next();
    } catch (e: any) {
      if (e?.response?.status === 401) {
        throw new UnauthorizedException('Token không hợp lệ hoặc đã hết hạn');
      }
      throw new ServiceUnavailableException(
        'Không thể kết nối đến dịch vụ xác thực (Auth Service trên cổng 3000)',
      );
    }
  }
}
