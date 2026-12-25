import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ExerciseCategory,
  normalizeSecondaryMuscleGroups,
  parseAnatomicalMuscleGroup,
  resolveExerciseMuscles,
} from '@harukaizen/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateExerciseDto } from './dto/create-exercise.dto.js';

@Injectable()
export class ExercisesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateExerciseDto) {
    const isCardio = dto.category === ExerciseCategory.CARDIO;

    let primaryMuscleGroup: string | null = null;
    let secondaryMuscleGroups: string[] = [];
    let isUnilateral = dto.isUnilateral ?? false;

    if (!isCardio) {
      const explicitPrimary = parseAnatomicalMuscleGroup(dto.primaryMuscleGroup);
      if (explicitPrimary !== null) {
        primaryMuscleGroup = explicitPrimary;
        secondaryMuscleGroups = normalizeSecondaryMuscleGroups(
          explicitPrimary,
          dto.secondaryMuscleGroups,
        );
        if (dto.isUnilateral === undefined) {
          isUnilateral = resolveExerciseMuscles({
            name: dto.name,
            category: dto.category,
            primaryMuscleGroup: explicitPrimary,
            secondaryMuscleGroups,
          }).isUnilateral;
        }
      } else {
        const resolved = resolveExerciseMuscles({
          name: dto.name,
          category: dto.category,
          secondaryMuscleGroups: dto.secondaryMuscleGroups,
          isUnilateral: dto.isUnilateral,
        });
        primaryMuscleGroup = resolved.primaryMuscleGroup;
        secondaryMuscleGroups = normalizeSecondaryMuscleGroups(
          resolved.primaryMuscleGroup,
          resolved.secondaryMuscleGroups,
        );
        isUnilateral = resolved.isUnilateral;
      }
    }

    return this.prisma.exercise.create({
      data: {
        name: dto.name,
        category: dto.category,
        primaryMuscleGroup,
        secondaryMuscleGroups,
        isUnilateral,
        equipment: dto.equipment,
        defaultMetValue: dto.defaultMetValue,
        createdByUserId: userId,
        isVerified: false,
      },
    });
  }

  async findAll(category?: string, primaryMuscleGroup?: string) {
    const cleanCategory = category?.trim() ? category.trim() : undefined;
    const cleanPrimaryMuscle = primaryMuscleGroup?.trim()
      ? (parseAnatomicalMuscleGroup(primaryMuscleGroup) ??
        primaryMuscleGroup.trim().toUpperCase())
      : undefined;

    return this.prisma.exercise.findMany({
      where: {
        deletedAt: null,
        ...(cleanCategory && { category: cleanCategory }),
        ...(cleanPrimaryMuscle && { primaryMuscleGroup: cleanPrimaryMuscle }),
      },
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const exercise = await this.prisma.exercise.findUnique({
      where: { id },
    });
    if (!exercise || exercise.deletedAt) {
      throw new NotFoundException('Esercizio non trovato.');
    }
    return exercise;
  }
}
