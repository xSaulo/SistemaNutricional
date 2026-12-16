import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  Food,
  FOOD_GROUP_CODES,
  FoodGroup,
  FoodGroupUpdate,
  foodGroupUpdateSchema,
  FoodInput,
  foodInputSchema,
  FoodListQuery,
  foodListQuerySchema,
  FoodUpdate,
  foodUpdateSchema,
  Page,
} from '@sn/shared';
import { CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { FoodsService } from './foods.service';

const uuid = new ParseUUIDPipe();

/** Base de alimentos y valores de los intercambios. Leerla es parte de armar planes. */
@Controller()
export class FoodsController {
  constructor(private readonly foods: FoodsService) {}

  @RequirePermission('nutrition.plans.read')
  @Get('food-groups')
  groups(@CurrentActor() actor: Actor): Promise<FoodGroup[]> {
    return this.foods.groups(actor.orgId);
  }

  @RequirePermission('nutrition.foods.manage')
  @Put('food-groups/:code')
  updateGroup(@CurrentActor() actor: Actor, @Param('code') code: string, @Body(new ZodBody(foodGroupUpdateSchema)) body: FoodGroupUpdate): Promise<FoodGroup> {
    if (!(FOOD_GROUP_CODES as readonly string[]).includes(code)) throw ApiError.notFound('Ese grupo no existe.');
    return this.foods.updateGroup(actor, code, body);
  }

  @RequirePermission('nutrition.plans.read')
  @Get('foods')
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(foodListQuerySchema)) query: FoodListQuery): Promise<Page<Food>> {
    return this.foods.list(actor, query);
  }

  @RequirePermission('nutrition.plans.read')
  @Get('foods/:id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Food> {
    return this.foods.get(actor, id);
  }

  @RequirePermission('nutrition.foods.manage')
  @Post('foods')
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(foodInputSchema)) body: FoodInput): Promise<Food> {
    return this.foods.create(actor, body);
  }

  @RequirePermission('nutrition.foods.manage')
  @Patch('foods/:id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(foodUpdateSchema)) body: FoodUpdate): Promise<Food> {
    return this.foods.update(actor, id, body);
  }
}
