<script lang="ts">
  // Viser en verdi; klikk gjør den om til et tallfelt. Enter/blur lagrer, Escape avbryter.
  import { tick } from 'svelte';

  interface Props {
    text: string;
    editText: string;
    label: string; // f.eks. «Skriv frekvens K1»
    oncommit: (value: string) => boolean | void;
    class?: string;
    disabled?: boolean;
    inputmode?: 'decimal' | 'text';
    editing?: boolean;
  }

  let {
    text,
    editText,
    label,
    oncommit,
    class: cls = '',
    disabled = false,
    inputmode = 'decimal',
    editing = $bindable(false),
  }: Props = $props();

  let draft = $state('');
  let input: HTMLInputElement | undefined = $state();
  let invalid = $state(false);

  $effect(() => {
    if (editing) {
      draft = editText;
      invalid = false;
      tick().then(() => {
        input?.focus();
        input?.select();
      });
    }
  });

  function commit() {
    if (!editing) return;
    const ok = oncommit(draft);
    if (ok === false) {
      invalid = true;
      input?.focus();
      return;
    }
    editing = false;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      invalid = false;
      editing = false;
    }
  }
</script>

{#if editing}
  <input
    bind:this={input}
    bind:value={draft}
    class="ev-input {cls}"
    class:invalid
    type="text"
    {inputmode}
    aria-label={label}
    aria-invalid={invalid}
    {onkeydown}
    onblur={() => {
      if (invalid) {
        invalid = false;
        editing = false;
      } else commit();
    }}
  />
{:else}
  <button
    type="button"
    class="ev-btn {cls}"
    aria-label="{label} (nå {text})"
    {disabled}
    onclick={() => (editing = true)}>{text}</button
  >
{/if}

<style>
  .ev-btn {
    border: 0;
    background: transparent;
    padding: 0 4px;
    border-radius: 6px;
    min-height: 34px;
    min-width: 44px;
    white-space: nowrap;
    color: inherit;
    cursor: text;
  }
  .ev-btn:hover:not(:disabled) {
    background: rgba(127, 127, 127, 0.12);
  }
  .ev-btn:disabled {
    cursor: default;
  }
  .ev-input {
    width: 5.5ch;
    min-width: 0;
    text-align: center;
    border: 1px solid var(--line-thumb);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
    padding: 0 4px;
    min-height: 34px;
  }
  .ev-input.invalid {
    border-color: var(--danger);
    box-shadow: 0 0 0 2px rgba(220, 38, 38, 0.25);
  }
</style>
