import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import {
  AdminCategoryRecord,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '../types/category';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 80;
const SLUG_MIN_LENGTH = 2;
const SLUG_MAX_LENGTH = 80;
const DESCRIPTION_MAX_LENGTH = 500;
const ICON_NAME_MAX_LENGTH = 60;

export type CategoryFormSubmitPayload =
  | {
      mode: 'create';
      data: CreateCategoryInput;
    }
  | {
      mode: 'edit';
      categoryId: string;
      data: UpdateCategoryInput;
    };

interface CategoryFormDialogProps {
  open: boolean;
  category: AdminCategoryRecord | null;
  submitting: boolean;
  apiError: string | null;
  onCancel: () => void;
  onSubmit: (payload: CategoryFormSubmitPayload) => void | Promise<void>;
}

function normalizeOptionalString(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function CategoryFormDialog({
  open,
  category,
  submitting,
  apiError,
  onCancel,
  onSubmit,
}: CategoryFormDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const nameInputId = useId();
  const slugInputId = useId();
  const categoryDescInputId = useId();
  const iconNameInputId = useId();
  const displayOrderInputId = useId();
  const isActiveInputId = useId();

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);
  const loadedCategoryIdRef = useRef<string | null>(null);

  const isEditMode = category !== null;

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [iconName, setIconName] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const currentCategoryId = category?.id ?? null;
    const justOpened = open && !wasOpenRef.current;
    const categoryChangedWhileOpen =
      open && wasOpenRef.current && loadedCategoryIdRef.current !== currentCategoryId;

    if (justOpened || categoryChangedWhileOpen) {
      if (category) {
        setName(category.name);
        setSlug(category.slug);
        setDescription(category.description ?? '');
        setIconName(category.icon_name ?? '');
        setDisplayOrder(String(category.display_order));
        setIsActive(category.is_active);
      } else {
        setName('');
        setSlug('');
        setDescription('');
        setIconName('');
        setDisplayOrder('0');
        setIsActive(true);
      }
      setValidationError(null);
      loadedCategoryIdRef.current = currentCategoryId;
    }

    if (!open) {
      loadedCategoryIdRef.current = null;
    }

    wasOpenRef.current = open;
  }, [open, category]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const focusTimer = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, submitting, onCancel]);

  if (!open) {
    return null;
  }

  const trimmedDescriptionLength = description.trim().length;
  const trimmedIconNameLength = iconName.trim().length;
  const displayError = validationError ?? apiError;

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    const trimmedName = name.trim();
    if (
      trimmedName.length < NAME_MIN_LENGTH ||
      trimmedName.length > NAME_MAX_LENGTH
    ) {
      setValidationError(
        `Category name must be between ${NAME_MIN_LENGTH} and ${NAME_MAX_LENGTH} characters.`
      );
      return;
    }

    const trimmedSlug = slug.trim();
    if (isEditMode) {
      if (
        trimmedSlug.length < SLUG_MIN_LENGTH ||
        trimmedSlug.length > SLUG_MAX_LENGTH
      ) {
        setValidationError(
          `Slug must be between ${SLUG_MIN_LENGTH} and ${SLUG_MAX_LENGTH} characters.`
        );
        return;
      }
      if (!SLUG_REGEX.test(trimmedSlug)) {
        setValidationError(
          'Slug must use lowercase letters, numbers, and single hyphens between words.'
        );
        return;
      }
    } else if (trimmedSlug.length > 0) {
      if (
        trimmedSlug.length < SLUG_MIN_LENGTH ||
        trimmedSlug.length > SLUG_MAX_LENGTH
      ) {
        setValidationError(
          `Slug must be between ${SLUG_MIN_LENGTH} and ${SLUG_MAX_LENGTH} characters when provided.`
        );
        return;
      }
      if (!SLUG_REGEX.test(trimmedSlug)) {
        setValidationError(
          'Slug must use lowercase letters, numbers, and single hyphens between words.'
        );
        return;
      }
    }

    const normalizedDescription = normalizeOptionalString(description);
    if (
      normalizedDescription !== null &&
      normalizedDescription.length > DESCRIPTION_MAX_LENGTH
    ) {
      setValidationError(
        `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer.`
      );
      return;
    }

    const normalizedIconName = normalizeOptionalString(iconName);
    if (
      normalizedIconName !== null &&
      normalizedIconName.length > ICON_NAME_MAX_LENGTH
    ) {
      setValidationError(
        `Icon name must be ${ICON_NAME_MAX_LENGTH} characters or fewer.`
      );
      return;
    }

    const trimmedOrder = displayOrder.trim();
    if (!/^\d+$/.test(trimmedOrder)) {
      setValidationError('Display order must be a whole number 0 or greater.');
      return;
    }
    const parsedOrder = Number.parseInt(trimmedOrder, 10);
    if (!Number.isSafeInteger(parsedOrder) || parsedOrder < 0) {
      setValidationError('Display order must be a whole number 0 or greater.');
      return;
    }

    setValidationError(null);

    if (!category) {
      const payload: CreateCategoryInput = {
        name: trimmedName,
        display_order: parsedOrder,
        is_active: isActive,
      };
      if (trimmedSlug.length > 0) {
        payload.slug = trimmedSlug;
      }
      if (normalizedDescription !== null) {
        payload.description = normalizedDescription;
      }
      if (normalizedIconName !== null) {
        payload.icon_name = normalizedIconName;
      }

      void onSubmit({
        mode: 'create',
        data: payload,
      });
      return;
    }

    const updates: UpdateCategoryInput = {};
    if (trimmedName !== category.name) {
      updates.name = trimmedName;
    }
    if (trimmedSlug !== category.slug) {
      updates.slug = trimmedSlug;
    }
    if (normalizedDescription !== (category.description ?? null)) {
      updates.description = normalizedDescription;
    }
    if (normalizedIconName !== (category.icon_name ?? null)) {
      updates.icon_name = normalizedIconName;
    }
    if (parsedOrder !== category.display_order) {
      updates.display_order = parsedOrder;
    }
    if (isActive !== category.is_active) {
      updates.is_active = isActive;
    }

    if (Object.keys(updates).length === 0) {
      setValidationError('No changes to save.');
      return;
    }

    void onSubmit({
      mode: 'edit',
      categoryId: category.id,
      data: updates,
    });
  };

  return (
    <div
      className="preview-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!submitting) {
          onCancel();
        }
      }}>
      <div
        className="moderation-modal category-form-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClick={(event) => event.stopPropagation()}>
        <div className="preview-modal-header">
          <div>
            <h2 id={titleId} className="preview-modal-title">
              {isEditMode ? `Edit "${category.name}"` : 'Create Marketplace Category'}
            </h2>
            <p id={descriptionId} className="preview-modal-subtitle">
              {isEditMode
                ? 'Update category metadata, display priority, or active catalog visibility.'
                : 'Add a marketplace category for artisan product classification and customer browsing.'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onCancel}
            disabled={submitting}>
            Close
          </button>
        </div>

        <form onSubmit={handleFormSubmit} noValidate>
          <div className="moderation-modal-body">
            <div className="category-form-grid">
              <div className="field-group">
                <label className="field-label" htmlFor={nameInputId}>
                  Category name (required)
                </label>
                <input
                  ref={nameInputRef}
                  id={nameInputId}
                  type="text"
                  className="text-input"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  placeholder="e.g. Handwoven Textiles"
                  maxLength={NAME_MAX_LENGTH}
                  disabled={submitting}
                  required
                />
                <span className="field-hint">
                  Between {NAME_MIN_LENGTH} and {NAME_MAX_LENGTH} characters.
                </span>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor={slugInputId}>
                  {isEditMode ? 'URL slug (required)' : 'URL slug (optional)'}
                </label>
                <input
                  id={slugInputId}
                  type="text"
                  className="text-input"
                  value={slug}
                  onChange={(event) => {
                    setSlug(event.target.value);
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  placeholder={isEditMode ? 'handwoven-textiles' : 'Auto-generated if left blank'}
                  maxLength={SLUG_MAX_LENGTH}
                  disabled={submitting}
                  required={isEditMode}
                />
                <span className="field-hint">
                  {isEditMode
                    ? 'Lowercase letters, numbers, and hyphens only.'
                    : 'Leave blank to auto-generate from name.'}
                </span>
              </div>
            </div>

            <div className="field-group">
              <div className="field-label-row">
                <label className="field-label" htmlFor={categoryDescInputId}>
                  Description (optional)
                </label>
                <span
                  className={`char-counter ${
                    trimmedDescriptionLength > DESCRIPTION_MAX_LENGTH
                      ? 'char-counter--error'
                      : ''
                  }`}>
                  {trimmedDescriptionLength} / {DESCRIPTION_MAX_LENGTH}
                </span>
              </div>
              <textarea
                id={categoryDescInputId}
                className="text-area category-desc-textarea"
                rows={3}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  if (validationError) {
                    setValidationError(null);
                  }
                }}
                placeholder="Describe what artisan goods belong in this category..."
                disabled={submitting}
              />
            </div>

            <div className="category-form-grid">
              <div className="field-group">
                <div className="field-label-row">
                  <label className="field-label" htmlFor={iconNameInputId}>
                    Icon name (optional)
                  </label>
                  <span
                    className={`char-counter ${
                      trimmedIconNameLength > ICON_NAME_MAX_LENGTH
                        ? 'char-counter--error'
                        : ''
                    }`}>
                    {trimmedIconNameLength} / {ICON_NAME_MAX_LENGTH}
                  </span>
                </div>
                <input
                  id={iconNameInputId}
                  type="text"
                  className="text-input"
                  value={iconName}
                  onChange={(event) => {
                    setIconName(event.target.value);
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  placeholder="e.g. sparkles-outline"
                  maxLength={ICON_NAME_MAX_LENGTH}
                  disabled={submitting}
                />
                <span className="field-hint">
                  Mobile icon identifier; clear field to remove.
                </span>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor={displayOrderInputId}>
                  Display order
                </label>
                <input
                  id={displayOrderInputId}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  className="text-input"
                  value={displayOrder}
                  onChange={(event) => {
                    setDisplayOrder(event.target.value);
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  disabled={submitting}
                  required
                />
                <span className="field-hint">
                  Lower numbers appear earlier (0 or greater).
                </span>
              </div>
            </div>

            <div className="category-checkbox-card">
              <label className="category-checkbox-label" htmlFor={isActiveInputId}>
                <input
                  id={isActiveInputId}
                  type="checkbox"
                  checked={isActive}
                  onChange={(event) => {
                    setIsActive(event.target.checked);
                    if (validationError) {
                      setValidationError(null);
                    }
                  }}
                  disabled={submitting}
                />
                <span>
                  <strong>Active category</strong>
                  <span className="category-checkbox-help">
                    Active categories are visible to customers and selectable on new artisan product submissions.
                  </span>
                </span>
              </label>
            </div>

            {displayError ? (
              <p className="field-error" role="alert">
                {displayError}
              </p>
            ) : null}
          </div>

          <div className="moderation-modal-footer">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onCancel}
              disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={submitting}>
              {submitting
                ? isEditMode
                  ? 'Saving...'
                  : 'Creating...'
                : isEditMode
                  ? 'Save Changes'
                  : 'Create Category'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
