import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ENV, Env } from '../config/env';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleVerifier } from './google.verifier';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        secret: env.JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256', expiresIn: env.ACCESS_TOKEN_TTL_SECONDS, issuer: 'sawari' },
        verifyOptions: { algorithms: ['HS256'], issuer: 'sawari' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, GoogleVerifier],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
