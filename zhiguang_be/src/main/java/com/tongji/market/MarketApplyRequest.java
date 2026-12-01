package com.tongji.market;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record MarketApplyRequest(
        @NotNull @Positive Long requestedPriceFen,
        @Positive Integer requestedTotalStock,
        @NotBlank @Size(max = 500) String applyReason,
        @NotBlank @Size(max = 1024) String attachmentUrl
) {}
