<script setup>
// shadcn-vue style wrapper of the reka-ui Tooltip (R10.20). Reka sets its position through CSSOM, which `style-src 'self'` allows.
import { TooltipArrow, TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui';

defineProps({ text: { type: String, required: true } });
</script>

<template>
	<TooltipProvider :delay-duration="300">
		<TooltipRoot>
			<TooltipTrigger as-child><slot /></TooltipTrigger>
			<TooltipPortal>
				<TooltipContent class="tk-tooltip" side="bottom" :side-offset="4" data-tooltip>
					{{ text }}
					<TooltipArrow class="fill-current" />
				</TooltipContent>
			</TooltipPortal>
		</TooltipRoot>
	</TooltipProvider>
</template>
