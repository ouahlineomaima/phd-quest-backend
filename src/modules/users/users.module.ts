import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { USER_MODEL, userSchema } from './persistence/models/user.model';
import { UsersRepository } from './persistence/repositories/users.repository';
@Module({
  imports: [MongooseModule.forFeature([{ name: USER_MODEL, schema: userSchema }])],
  providers: [UsersRepository],
  exports: [UsersRepository, MongooseModule],
})
export class UsersModule {}
