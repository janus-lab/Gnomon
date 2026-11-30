<svelte:options runes={true} />

<script lang="ts">
  import List from '../../components/list/list.svelte'
  import ListItem from '../../components/list-item/list-item.svelte'
  import Title from '../../components/title/title.svelte'
  import { openTemplateRef } from './templates-svelte-helpers'

  import { templateRefs } from './templates-utils'

  const groups = ['Body', 'Mind', 'Life'].map((g) => ({ name: g, refs: templateRefs.filter((r) => (r.group || 'Life') === g) }))
</script>

{#each groups as group (group.name)}
  <List solo outside title={group.name}>
  {#each group.refs as templateRef (templateRef.url)}
    <ListItem
      detail
      bottomLine={16}
      clickable
      on:click={() => {
        openTemplateRef(templateRef.url)
      }}
    >
      <Title>{templateRef.title}</Title>
      {#if templateRef.description}
        <p class="text-sm text-gray-500 dark:text-gray-400 leading-snug">{templateRef.description}</p>
      {/if}
    </ListItem>
  {/each}
  </List>
{/each}
